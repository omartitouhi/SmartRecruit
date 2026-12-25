import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { testsApi } from '../../api/jobExtras';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { toUiError } from '../../lib/errors';
import { answerOf, emptyDraft, type ExerciseDraft } from '../../lib/exercises';
import { pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { storage } from '../../lib/storage';
import type { MyTest, RunningTest } from '../../types';
import { CodingExercise } from './CodingExercise';

/** Une correction prend quelques secondes ; passé ce délai, le serveur la reprend seul et la page n'insiste plus. */
const GRADING_POLL_MS = 2000;
const GRADING_POLLS = 45;

/** FE-JOB-12 : passage chronométré ; le serveur tient l'heure, l'écran envoie les réponses à la fin du temps. */
export function TakeTestPage() {
  useDocumentTitle('Test technique');
  const { jobId = '' } = useParams();
  const test = useAsync(async () => (await testsApi.mine([jobId]))[0] ?? null, [jobId]);
  const [running, setRunning] = useState<RunningTest | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grading = test.data?.state === 'GRADING';
  const [polls, setPolls] = useState(0);
  const { setData } = test;
  useEffect(() => {
    if (!grading || polls >= GRADING_POLLS) return;
    const timer = setTimeout(async () => {
      const [fresh] = await testsApi.mine([jobId]).catch(() => []);
      if (fresh && fresh.state !== 'GRADING') setData(fresh);
      else setPolls((n) => n + 1);
    }, GRADING_POLL_MS);
    return () => clearTimeout(timer);
  }, [grading, polls, jobId, setData]);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      setRunning(await testsApi.start(jobId));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setStarting(false);
    }
  }

  if (test.loading) return <PageSkeleton />;
  return (
    <div className={running?.exercises?.length ? 'page' : 'page page--doc'}>
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/applications">Mes candidatures</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Test technique</span>
      </nav>
      <h1 className="page-head__title">Test technique</h1>
      {test.error ? (
        <ErrorState error={test.error} onRetry={test.reload} />
      ) : !test.data ? (
        <EmptyState title="Cette offre n’a pas de test" action={<ButtonLink to="/candidate/applications">Mes candidatures</ButtonLink>} />
      ) : running ? (
        <Quiz
          test={running}
          onDone={(result) => {
            setRunning(null);
            test.setData(result);
          }}
        />
      ) : test.data.state === 'SUBMITTED' ? (
        <Result test={test.data} />
      ) : test.data.state === 'GRADING' ? (
        <Alert tone="info" title="Réponses envoyées">
          {polls < GRADING_POLLS
            ? 'Votre code est en cours de correction. Votre note arrive dans quelques secondes.'
            : 'La correction prend plus de temps que prévu. Vous n’avez rien à refaire : votre note s’affichera dans vos candidatures.'}
        </Alert>
      ) : test.data.state === 'EXPIRED' ? (
        <Alert tone="warning" title="Temps écoulé">
          Le test s’est terminé sans que vos réponses soient envoyées.
        </Alert>
      ) : (
        <section className="panel stack">
          <p>
            {announced(test.data)}, {test.data.durationMinutes} minutes. Note minimale : {test.data.passScore} %.
          </p>
          <p className="muted">Une seule tentative. Le chronomètre continue même si vous quittez la page.</p>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="detail-actions">
            <Button loading={starting} onClick={start}>
              {test.data.state === 'IN_PROGRESS' ? 'Reprendre le test' : 'Commencer le test'}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

function announced({ questionCount, exerciseCount = 0 }: MyTest) {
  const questions = pluralize(questionCount, 'question');
  const exercises = pluralize(exerciseCount, 'exercice de code', 'exercices de code');
  if (!exerciseCount) return `${questions} à choix unique`;
  return questionCount ? `${questions} à choix unique et ${exercises}` : exercises;
}

function Result({ test }: { test: MyTest }) {
  const passed = (test.score ?? 0) >= test.passScore;
  return (
    <Alert tone={passed ? 'success' : 'neutral'} title={`Votre note : ${test.score} %`}>
      {passed ? 'Vous avez réussi le test.' : `La note minimale était de ${test.passScore} %.`} L’entreprise voit votre résultat.
    </Alert>
  );
}

const remaining = (expiresAt: string) => Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000));

interface Draft {
  answers: Record<string, number>;
  code: Record<string, ExerciseDraft>;
}

/** Le brouillon reste dans le navigateur : une page rechargée par erreur ne perd pas un programme. */
const draftKey = (test: RunningTest) => `sr.test.${test.jobId}.${test.expiresAt}`;

function readDraft(test: RunningTest): Draft {
  try {
    const saved = JSON.parse(storage.get(draftKey(test)) ?? '{}') as Partial<Draft>;
    return { answers: saved.answers ?? {}, code: saved.code ?? {} };
  } catch {
    return { answers: {}, code: {} };
  }
}

function Quiz({ test, onDone }: { test: RunningTest; onDone: (result: MyTest) => void }) {
  const [answers, setAnswers] = useState(() => readDraft(test).answers);
  const [code, setCode] = useState(() => readDraft(test).code);
  const exercises = test.exercises ?? [];
  const [left, setLeft] = useState(() => remaining(test.expiresAt));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSent = useRef(false);

  useEffect(() => {
    storage.set(draftKey(test), JSON.stringify({ answers, code }));
  }, [test, answers, code]);

  const submit = useCallback(async () => {
    setSending(true);
    setError(null);
    const work = (test.exercises ?? []).flatMap((e) => (code[e.id] && answerOf(e, code[e.id])) ?? []);
    try {
      const result = await testsApi.submit(test.jobId, answers, test.exercises?.length ? work : undefined);
      storage.remove(draftKey(test));
      onDone(result);
    } catch (err) {
      setError(toUiError(err).message);
      setSending(false);
    }
  }, [answers, code, onDone, test]);

  useEffect(() => {
    const timer = setInterval(() => setLeft(remaining(test.expiresAt)), 1000);
    return () => clearInterval(timer);
  }, [test.expiresAt]);

  // Time is up: what is answered is sent, once.
  useEffect(() => {
    if (left > 0 || autoSent.current || sending) return;
    autoSent.current = true;
    void submit();
  }, [left, sending, submit]);

  const missing = test.questions.length - Object.keys(answers).length;
  const missingCode = exercises.filter((e) => !code[e.id] || !answerOf(e, code[e.id])).length;
  return (
    <form
      className="panel form"
      onSubmit={(e) => {
        e.preventDefault();
        const skipped = [missing && pluralize(missing, 'question'), missingCode && pluralize(missingCode, 'exercice')].filter(Boolean).join(' et ');
        if (skipped && !window.confirm(`${skipped} sans réponse. Envoyer quand même ?`)) return;
        void submit();
      }}
    >
      <p className={left <= 60 ? 'countdown countdown--low' : 'countdown'} role="timer">
        Temps restant : {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </p>
      {test.questions.map((q, i) => (
        <fieldset key={q.id} className="fieldset" disabled={sending || left === 0}>
          <legend className="cell-strong">
            {i + 1}. {q.text}
          </legend>
          {q.options.map((option, o) => (
            <label key={o} className="check">
              <input type="radio" name={q.id} checked={answers[q.id] === o} onChange={() => setAnswers((a) => ({ ...a, [q.id]: o }))} />
              {option}
            </label>
          ))}
        </fieldset>
      ))}
      {exercises.map((e, i) => (
        <CodingExercise
          key={e.id}
          jobId={test.jobId}
          number={i + 1}
          exercise={e}
          draft={code[e.id] ?? emptyDraft(e)}
          onChange={(draft) => setCode((c) => ({ ...c, [e.id]: draft }))}
          disabled={sending || left === 0}
        />
      ))}
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" loading={sending}>
        Envoyer mes réponses
      </Button>
    </form>
  );
}
