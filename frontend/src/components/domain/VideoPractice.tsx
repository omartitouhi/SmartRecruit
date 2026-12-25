import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { coachingApi, type NextQuestion, type PracticeExchange, type PracticeOptions, type PracticeQuestion } from '../../api/coaching';
import { toUiError } from '../../lib/errors';
import { formatClock } from '../../lib/format';
import { captureFrame, MAX_ANSWER_SECONDS, record, type Recording } from '../../lib/recorder';
import { frenchVoiceKind, onVoicesChange, speak } from '../../lib/speak';
import { useAsync } from '../../lib/useAsync';
import { useLocalMedia, type LocalMedia } from '../../lib/useLocalMedia';
import { useTracksStream } from '../../lib/useTracksStream';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../ui/States';
import { HangUpIcon } from './CallIcons';
import { CallButton, DeviceSettings, MicCamButtons } from './MediaControls';
import { VideoTile } from './VideoTile';

interface CallProps {
  jobId: string;
  /** Offre d'un autre site (AI-TRACK-02). */
  external?: boolean;
  options: PracticeOptions;
  /** Programme prévu : la première question, et combien il y en a. */
  questions: PracticeQuestion[];
  /** Vide si le candidat raccroche avant de répondre. */
  onDone: (exchanges: PracticeExchange[]) => void;
}

/**
 * FE-INT-07 — appel vidéo avec l'IA (AI-INT-03) : elle lit chaque question, le candidat répond à voix haute (ou par écrit),
 * une image de la webcam sert aux conseils de cadrage. Chaque question dépend de toutes les réponses (AI-INT-04).
 * Le son et l'image ne sont jamais gardés, et rien n'est transmis à l'entreprise.
 */
export default function VideoPractice({ onWritten, ...call }: CallProps & { onWritten: () => void }) {
  const status = useAsync(() => coachingApi.videoStatus(), []);
  const [inCall, setInCall] = useState(false);

  if (status.error) return <ErrorState error={status.error} onRetry={status.reload} />;
  if (!status.data) return <PageSkeleton />;
  return (
    <Studio
      {...call}
      speech={status.data.speech}
      interviewer={status.data.interviewer}
      inCall={inCall}
      onStart={() => setInCall(true)}
      onWritten={onWritten}
    />
  );
}

function Studio({ speech, interviewer, inCall, onStart, onWritten, ...call }: CallProps & {
  speech: boolean;
  interviewer: boolean;
  inCall: boolean;
  onStart: () => void;
  onWritten: () => void;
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

function Interview({ jobId, external, options, questions, media, speech, interviewer, onlineVoice, onDone }: CallProps & {
  media: LocalMedia;
  speech: boolean;
  interviewer: boolean;
  onlineVoice: boolean;
}) {
  const [current, setCurrent] = useState<NextQuestion>({ ...questions[0], followUp: false });
  const [exchanges, setExchanges] = useState<PracticeExchange[]>([]);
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

  const { question } = current;
  const at = exchanges.filter((e) => !e.followUp).length - (current.followUp ? 1 : 0);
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
      const sound = record(audio);
      recording.current = sound;
      return () => {
        if (recording.current === sound) {
          sound.cancel();
          recording.current = null;
        }
      };
    } catch {
      setTyping(true);
      setError('L’enregistrement n’est pas possible dans ce navigateur : écrivez votre réponse.');
    }
  }, [step, question, oral, audio]);

  const submit = useCallback(async (skip = false) => {
    const sound = recording.current;
    recording.current = null;
    setStep('thinking');
    setElapsed(0);
    setError(null);
    let answer = '';
    try {
      let seconds: number | null = null;
      if (skip) sound?.cancel();
      else if (sound) {
        const spoken = await coachingApi.transcribe(await sound.stop());
        answer = spoken.text.trim();
        seconds = spoken.durationSeconds;
        if (!answer) {
          if (!alive.current) return;
          setError('Je n’ai rien entendu. Vérifiez votre micro et répondez à nouveau, ou écrivez votre réponse.');
          setStep('answering');
          return;
        }
      } else answer = text.trim();
      // The API reads at most 3000 characters; two minutes and a half of speech fit.
      answer = answer.slice(0, 3000);
      const image = media.camOn && interviewer && !skip ? (frame.current ?? captureFrame(video.current)) : null;
      // Together: the candidate waits once, not twice.
      const [{ score, strengths, improvements, presence }, next] = await Promise.all([
        coachingApi.videoAnswer(jobId, { question: current.question, skills: current.skills, followUp: current.followUp, answer, frame: image }, external),
        coachingApi.nextQuestion(jobId, options, [...exchanges, { ...current, answer }], external),
      ]);
      if (!alive.current) return;
      const all = [...exchanges, { ...current, answer, score, strengths, improvements, seconds, presence }];
      setExchanges(all);
      setText('');
      if (!next) return onDone(all);
      setCurrent(next);
      setStep('asking');
    } catch (err) {
      if (!alive.current) return;
      const { message, status } = toUiError(err);
      setError(message);
      if (sound && answer) {
        // Already transcribed: nothing to say again.
        setText(answer);
        setTyping(true);
      } else if (sound && status !== 429) setTyping(true); // Speech is down or refused the sound: the interview goes on in writing.
      setStep('answering');
    }
  }, [current, exchanges, external, interviewer, jobId, media.camOn, onDone, options, text]);

  useEffect(() => {
    if (step === 'answering' && oral && elapsed >= MAX_ANSWER_SECONDS) void submit();
  }, [step, oral, elapsed, submit]);

  const note = step === 'asking' ? 'Pose sa question' : step === 'thinking' ? 'Réfléchit à votre réponse…' : 'Vous écoute';
  return (
    <div className="call call--practice">
      <header className="call__head">
        <p className="call__title" aria-live="polite">
          Question {at + 1} sur {questions.length}
          {current.followUp && <span className="muted"> · relance</span>}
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
