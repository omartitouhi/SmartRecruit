import { useCallback, useEffect, useRef, useState } from 'react';
import { coachingApi } from '../../api/coaching';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { toUiError } from '../../lib/errors';
import { ANSWER_MAX } from '../../lib/firstInterview';
import { formatClock } from '../../lib/format';
import { MAX_ANSWER_SECONDS, record, type Recording } from '../../lib/recorder';
import type { MyFirstInterview } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';

type Step = 'writing' | 'listening' | 'transcribing' | 'sending';

/**
 * FE-AIINT-02 — une question à la fois, relances comprises. À voix haute si le candidat l'a accepté : il relit et corrige le
 * texte avant de l'envoyer. Chaque réponse envoyée est gardée, il peut donc s'arrêter et reprendre plus tard.
 */
export function FirstInterviewTalk({ interview, speech, onChange }: {
  interview: MyFirstInterview;
  /** La transcription est installée sur cette plateforme. */
  speech: boolean;
  onChange: (next: MyFirstInterview) => void;
}) {
  const current = interview.current!;
  const [step, setStep] = useState<Step>('writing');
  const [text, setText] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [voice, setVoice] = useState<Blob | null>(null);
  const live = useRef<{ recording: Recording; track: MediaStreamTrack } | null>(null);
  const alive = useRef(true);
  const oral = interview.voiceConsent && speech;

  const release = useCallback(() => {
    live.current?.recording.cancel();
    live.current?.track.stop();
    live.current = null;
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      release();
    };
  }, [release]);

  async function listen() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const [track] = stream.getTracks();
      if (!alive.current) return track.stop();
      live.current = { recording: record(track), track };
      setVoice(null);
      setStep('listening');
    } catch {
      setError('Le micro n’est pas accessible. Autorisez-le dans la barre d’adresse du navigateur, ou écrivez votre réponse.');
    }
  }

  const stop = useCallback(async () => {
    const recorded = live.current;
    if (!recorded) return;
    live.current = null;
    setStep('transcribing');
    try {
      const wav = await recorded.recording.stop();
      const spoken = (await coachingApi.transcribe(wav)).text.trim();
      if (!alive.current) return;
      if (spoken) {
        setText(spoken.slice(0, ANSWER_MAX));
        setVoice(recorded.recording.original());
      } else setError('Je n’ai rien entendu. Vérifiez votre micro et répondez à nouveau, ou écrivez votre réponse.');
    } catch (err) {
      if (alive.current) setError(toUiError(err).message);
    } finally {
      recorded.track.stop();
      if (alive.current) setStep('writing');
    }
  }, []);

  useEffect(() => {
    if (step !== 'listening') return;
    const startedAt = Date.now();
    setElapsed(0);
    const clock = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setElapsed(seconds);
      if (seconds >= MAX_ANSWER_SECONDS) void stop();
    }, 250);
    return () => clearInterval(clock);
  }, [step, stop]);

  async function send(answer: string) {
    setStep('sending');
    setError(null);
    try {
      const next = await firstInterviewsApi.answer(interview.applicationId, current.step, answer, answer ? voice : null);
      if (!alive.current) return;
      setText('');
      setVoice(null);
      onChange(next);
    } catch (err) {
      if (alive.current) setError(toUiError(err).message);
    } finally {
      if (alive.current) setStep('writing');
    }
  }

  const busy = step === 'sending' || step === 'transcribing';
  return (
    <section className="panel stack first-interview__talk" aria-label="Entretien">
      <p className="muted">
        {`Question ${current.question + 1} sur ${interview.questions} · ${current.criterion}`}
        {current.followUp && <span> · relance</span>}
      </p>
      <p className="first-interview__question" aria-live="polite">
        {current.text}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {step === 'listening' ? (
        <div className="stack">
          <p className="call__time call__time--rec" role="timer" aria-label="Durée de la réponse">
            {formatClock(elapsed)} / {formatClock(MAX_ANSWER_SECONDS)}
          </p>
          <span className="detail-actions">
            <Button onClick={() => void stop()}>J’ai terminé</Button>
            <Button
              variant="quiet"
              onClick={() => {
                release();
                setStep('writing');
              }}
            >
              Annuler
            </Button>
          </span>
        </div>
      ) : (
        <>
          <TextAreaField
            label="Votre réponse"
            rows={7}
            maxLength={ANSWER_MAX}
            value={text}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            hint={
              voice
                ? 'Relisez et corrigez le texte. Votre enregistrement est envoyé avec lui, tel quel.'
                : 'Appuyez-vous sur une situation vécue : le contexte, ce que vous avez fait, le résultat.'
            }
          />
          <span className="detail-actions">
            <Button loading={step === 'sending'} disabled={busy || !text.trim()} onClick={() => void send(text.trim())}>
              Envoyer ma réponse
            </Button>
            {oral && (
              <Button variant="ghost" loading={step === 'transcribing'} disabled={busy} onClick={() => void listen()}>
                {voice ? 'Recommencer à voix haute' : 'Répondre à voix haute'}
              </Button>
            )}
            {voice && (
              <Button variant="quiet" disabled={busy} onClick={() => setVoice(null)}>
                Envoyer seulement le texte
              </Button>
            )}
            <Button variant="quiet" disabled={busy} onClick={() => void send('')}>
              Passer la question
            </Button>
          </span>
        </>
      )}
      <p className="field__hint">Une réponse envoyée ne change plus. Vous pouvez fermer la page et reprendre plus tard.</p>
    </section>
  );
}
