import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { coachingApi, type PracticeQuestion } from '../../api/coaching';
import { toUiError } from '../../lib/errors';
import { formatClock, scoreBand } from '../../lib/format';
import { captureFrame, MAX_ANSWER_SECONDS, record, type Recording } from '../../lib/recorder';
import { frenchVoiceKind, onVoicesChange, speak } from '../../lib/speak';
import { useAsync } from '../../lib/useAsync';
import { useLocalMedia, type LocalMedia } from '../../lib/useLocalMedia';
import { useTracksStream } from '../../lib/useTracksStream';
import { framingAdvice, MAX_FOLLOW_UPS, overallScore, speakingPace, type Exchange } from '../../lib/videoPractice';
import { Button, ButtonLink } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../ui/States';
import { Tag } from '../ui/Tag';
import { HangUpIcon } from './CallIcons';
import { FeedbackList } from './FeedbackList';
import { CallButton, DeviceSettings, MicCamButtons } from './MediaControls';
import { VideoTile } from './VideoTile';

interface Props {
  jobId: string;
  questions: PracticeQuestion[];
  onRestart: () => void;
  onWritten: () => void;
}

/**
 * FE-INT-07 — appel vidéo avec l'IA (AI-INT-03) : elle lit chaque question, le candidat répond à voix haute (ou par écrit),
 * une image de la webcam sert aux conseils de cadrage. Rien n'est enregistré ni transmis à l'entreprise.
 */
export default function VideoPractice({ jobId, questions, onRestart, onWritten }: Props) {
  const status = useAsync(() => coachingApi.videoStatus(), []);
  const [phase, setPhase] = useState<'setup' | 'call'>('setup');
  const [report, setReport] = useState<Exchange[] | null>(null);

  if (report) return <Report jobId={jobId} exchanges={report} onRestart={onRestart} />;
  if (status.error) return <ErrorState error={status.error} onRetry={status.reload} />;
  if (!status.data) return <PageSkeleton />;
  return (
    <Studio
      jobId={jobId}
      questions={questions}
      speech={status.data.speech}
      interviewer={status.data.interviewer}
      inCall={phase === 'call'}
      onStart={() => setPhase('call')}
      onWritten={onWritten}
      onDone={setReport}
    />
  );
}

function Studio({ speech, interviewer, inCall, onStart, onWritten, ...call }: {
  jobId: string;
  questions: PracticeQuestion[];
  speech: boolean;
  interviewer: boolean;
  inCall: boolean;
  onStart: () => void;
  onWritten: () => void;
  onDone: (exchanges: Exchange[]) => void;
}) {
  const media = useLocalMedia();
  const preview = useTracksStream(media.video);
  const voice = useSyncExternalStore(onVoicesChange, frenchVoiceKind);
  const [onlineVoice, setOnlineVoice] = useState(false);
  if (inCall) return <Interview {...call} onlineVoice={onlineVoice} media={media} speech={speech} interviewer={interviewer} />;
  return (
    <div className="lobby">
      <div className="lobby__preview">
        <VideoTile
          name="Vous"
          stream={preview}
          showVideo={media.camOn}
          muted
          mirrored
          micOn={media.micOn}
          note={media.ready ? null : 'Ouverture de la caméra…'}
        />
        <div className="call-bar">
          <MicCamButtons media={media} />
        </div>
      </div>
      <section className="panel stack" aria-labelledby="setup-title">
        <h2 className="panel__title" id="setup-title">
          Avant de commencer
        </h2>
        <DeviceSettings media={media} />
        <ul className="career">
          <li>L’IA pose une question ; répondez à voix haute, puis cliquez sur « J’ai terminé ».</li>
          <li>La note porte sur le contenu de vos réponses, jamais sur votre apparence ni votre voix.</li>
          <li>
            {interviewer
              ? 'Une image par réponse sert à vos conseils de cadrage. Le son et l’image sont analysés sur nos serveurs, puis oubliés.'
              : 'Aucune image n’est envoyée : l’analyse vidéo n’est pas installée sur cette plateforme.'}
          </li>
        </ul>
        {voice === 'online' && (
          <label className="check">
            <input type="checkbox" checked={onlineVoice} onChange={(e) => setOnlineVoice(e.target.checked)} />
            <span>
              Lire les questions à voix haute avec la voix en ligne du navigateur. Leur texte est alors envoyé à l’éditeur du navigateur ;
              sinon, elles s’affichent seulement.
            </span>
          </label>
        )}
        {voice === 'none' && (
          <p className="muted">Aucune voix française sur cet appareil : les questions s’affichent à l’écran, sans être lues.</p>
        )}
        {!speech && <Alert tone="info">La transcription n’est pas installée sur cette plateforme : vous écrirez vos réponses pendant l’appel.</Alert>}
        <div className="detail-actions">
          <Button size="lg" disabled={!media.ready} onClick={onStart}>
            Commencer l’entretien
          </Button>
          <Button size="lg" variant="ghost" onClick={onWritten}>
            Répondre par écrit
          </Button>
        </div>
      </section>
    </div>
  );
}

type Step = 'asking' | 'answering' | 'thinking';
/** Assez tard pour que le candidat se soit installé, assez tôt pour les réponses courtes. */
const FRAME_AFTER_MS = 3000;

function Interview({ jobId, questions, media, speech, interviewer, onlineVoice, onDone }: {
  jobId: string;
  questions: PracticeQuestion[];
  media: LocalMedia;
  speech: boolean;
  interviewer: boolean;
  onlineVoice: boolean;
  onDone: (exchanges: Exchange[]) => void;
}) {
  const [at, setAt] = useState(0);
  /** Relance en cours sur la question `at`. */
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState(0);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [step, setStep] = useState<Step>('asking');
  const [typing, setTyping] = useState(!speech);
  const [text, setText] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const recording = useRef<Recording | null>(null);
  const frame = useRef<string | null>(null);
  const alive = useRef(true);
  const mine = useTracksStream(media.video);

  const question = followUp ?? questions[at].question;
  const oral = !typing && media.micOn;
  const { audio } = media;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The interviewer speaks, then listens.
  useEffect(() => {
    if (step !== 'asking') return;
    let current = true;
    const voice = speak(question, onlineVoice);
    void voice.done.then(() => current && setStep('answering'));
    return () => {
      current = false;
      voice.cancel();
    };
  }, [step, question, onlineVoice]);

  useEffect(() => {
    if (step !== 'answering') return;
    const startedAt = Date.now();
    setElapsed(0);
    frame.current = null;
    const clock = setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 250);
    const shot = interviewer ? setTimeout(() => (frame.current = captureFrame(video.current)), FRAME_AFTER_MS) : undefined;
    return () => {
      clearInterval(clock);
      clearTimeout(shot);
    };
  }, [step, question, interviewer]);

  useEffect(() => {
    if (step !== 'answering' || !oral || !audio) return;
    try {
      const current = record(audio);
      recording.current = current;
      return () => {
        if (recording.current === current) {
          current.cancel();
          recording.current = null;
        }
      };
    } catch {
      setTyping(true);
      setError('L’enregistrement n’est pas possible dans ce navigateur : écrivez votre réponse.');
    }
  }, [step, question, oral, audio]);

  const submit = useCallback(async (skip = false) => {
    const current = recording.current;
    recording.current = null;
    setStep('thinking');
    setElapsed(0);
    setError(null);
    try {
      let answer = '';
      let seconds: number | null = null;
      if (skip) current?.cancel();
      else if (current) {
        const spoken = await coachingApi.transcribe(await current.stop());
        answer = spoken.text.trim();
        seconds = spoken.durationSeconds;
        if (!answer) {
          if (!alive.current) return;
          setError('Je n’ai rien entendu. Vérifiez votre micro et répondez à nouveau, ou écrivez votre réponse.');
          setStep('answering');
          return;
        }
      } else answer = text.trim();
      const feedback = await coachingApi.videoAnswer(jobId, {
        question,
        skills: questions[at].skills,
        // The API reads at most 3000 characters; two minutes and a half of speech fit.
        answer: answer.slice(0, 3000),
        frame: media.camOn && interviewer && !skip ? (frame.current ?? captureFrame(video.current)) : null,
        followUpAllowed: !followUp && !skip && followUps < MAX_FOLLOW_UPS,
      });
      if (!alive.current) return;
      const all = [...exchanges, { answer, seconds, feedback }];
      setExchanges(all);
      setText('');
      if (feedback.followUp) {
        setFollowUp(feedback.followUp);
        setFollowUps((n) => n + 1);
        setStep('asking');
      } else if (at + 1 < questions.length) {
        setFollowUp(null);
        setAt(at + 1);
        setStep('asking');
      } else onDone(all);
    } catch (err) {
      if (!alive.current) return;
      const { message, status } = toUiError(err);
      setError(message);
      // Speech is down or refused the sound: the interview goes on in writing.
      if (current && status !== 429) setTyping(true);
      setStep('answering');
    }
  }, [at, exchanges, followUp, followUps, interviewer, jobId, media.camOn, onDone, question, questions, text]);

  useEffect(() => {
    if (step === 'answering' && oral && elapsed >= MAX_ANSWER_SECONDS) void submit();
  }, [step, oral, elapsed, submit]);

  const note = step === 'asking' ? 'Pose sa question' : step === 'thinking' ? 'Réfléchit à votre réponse…' : 'Vous écoute';
  return (
    <div className="call call--practice">
      <header className="call__head">
        <p className="call__title" aria-live="polite">
          Question {at + 1} sur {questions.length}
          {followUp && <span className="muted"> · relance</span>}
        </p>
        {step === 'answering' && oral && (
          <span className="call__time call__time--rec" role="timer" aria-label="Durée de la réponse">
            {formatClock(elapsed)} / {formatClock(MAX_ANSWER_SECONDS)}
          </span>
        )}
      </header>
      <div className="call__stage" data-count={2}>
        <VideoTile name="Recruteur IA" stream={null} showVideo={false} note={note}>
          <span className="ai-face" data-step={step} aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </VideoTile>
        <VideoTile name="Vous" stream={mine} showVideo={media.camOn} muted mirrored micOn={media.micOn} videoRef={video} />
      </div>
      <p className="call__caption" aria-live="polite">
        {question}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {!typing && !media.micOn && step === 'answering' && (
        <Alert tone="warning">Votre micro est coupé : activez-le ou écrivez votre réponse.</Alert>
      )}
      {typing && (
        <TextAreaField
          label="Votre réponse"
          rows={5}
          maxLength={3000}
          value={text}
          disabled={step === 'thinking'}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <div className="call__actions">
        {step === 'asking' ? (
          <Button onClick={() => setStep('answering')}>Répondre maintenant</Button>
        ) : (
          <Button loading={step === 'thinking'} disabled={typing ? !text.trim() : !oral} onClick={() => void submit()}>
            J’ai terminé
          </Button>
        )}
        <Button variant="ghost" disabled={step === 'thinking'} onClick={() => void submit(true)}>
          Passer la question
        </Button>
        {speech && (
          <Button variant="quiet" disabled={step === 'thinking'} onClick={() => setTyping((t) => !t)}>
            {typing ? 'Répondre à voix haute' : 'Écrire ma réponse'}
          </Button>
        )}
      </div>
      <div className="call-bar" role="toolbar" aria-label="Commandes de l’appel">
        <MicCamButtons media={media} />
        <CallButton label={exchanges.length ? 'Terminer et voir mon bilan' : 'Quitter l’appel'} tone="danger" onClick={() => onDone(exchanges)}>
          <HangUpIcon />
        </CallButton>
      </div>
    </div>
  );
}

function Report({ jobId, exchanges, onRestart }: { jobId: string; exchanges: Exchange[]; onRestart: () => void }) {
  const score = overallScore(exchanges);
  const framing = framingAdvice(exchanges);
  const pace = speakingPace(exchanges);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="report-title">
        <h2 className="panel__title" id="report-title" ref={title} tabIndex={-1}>
          Votre bilan
        </h2>
        {exchanges.length ? (
          <>
            <p className="detail-score">
              <span className="serif">{score}</span>
              <span className="muted"> / 100</span> <Tag tone={scoreBand(score).tone}>{scoreBand(score).label}</Tag>
            </p>
            <p className="muted">
              Note indicative, sur le contenu de vos réponses. Une IA peut se tromper : gardez ce qui vous aide.
            </p>
          </>
        ) : (
          <p>Vous avez quitté l’appel avant de répondre : il n’y a pas de bilan.</p>
        )}
        <div className="detail-actions">
          <Button onClick={onRestart}>Recommencer</Button>
          <ButtonLink variant="ghost" to={`/candidate/jobs/${jobId}`}>
            Retour à l’offre
          </ButtonLink>
        </div>
      </section>
      {(framing || pace) && (
        <section className="panel" aria-labelledby="presence-title">
          <h2 className="panel__title" id="presence-title">
            À l’image et à l’oral
          </h2>
          <p className="muted">Des conseils pratiques, qui ne comptent pas dans la note.</p>
          <ul className="career">
            {pace && (
              <li>
                {pace.advice} <span className="muted">({pace.wordsPerMinute} mots par minute)</span>
              </li>
            )}
            {framing?.map((advice) => <li key={advice}>{advice}</li>)}
            {framing?.length === 0 && <li>Cadrage, lumière et arrière-plan : rien à changer.</li>}
          </ul>
        </section>
      )}
      {exchanges.map(({ answer, feedback }, i) => (
        <section key={i} className="panel" aria-label={`Réponse ${i + 1}`}>
          <h2 className="panel__title">{feedback.question}</h2>
          <Tag tone={scoreBand(feedback.score).tone}>{feedback.score}/100</Tag>
          {answer && (
            <details className="cover-letter">
              <summary>Votre réponse</summary>
              <p className="cover-letter__text">{answer}</p>
            </details>
          )}
          {feedback.strengths.length > 0 && <FeedbackList title="Points forts" items={feedback.strengths} />}
          {feedback.improvements.length > 0 && <FeedbackList title="À améliorer" items={feedback.improvements} />}
        </section>
      ))}
    </div>
  );
}
