import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { testsApi } from '../../api/jobExtras';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { toUiError } from '../../lib/errors';
import { pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { MyTest, RunningTest } from '../../types';

/** FE-JOB-12 : passage chronométré ; le serveur tient l'heure, l'écran envoie les réponses à la fin du temps. */
export function TakeTestPage() {
  useDocumentTitle('Test technique');
  const { jobId = '' } = useParams();
  const test = useAsync(async () => (await testsApi.mine([jobId]))[0] ?? null, [jobId]);
  const [running, setRunning] = useState<RunningTest | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="page page--doc">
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
      ) : test.data.state === 'EXPIRED' ? (
        <Alert tone="warning" title="Temps écoulé">
          Le test s’est terminé sans que vos réponses soient envoyées.
        </Alert>
      ) : (
        <section className="panel stack">
          <p>
            {pluralize(test.data.questionCount, 'question')} à choix unique, {test.data.durationMinutes} minutes. Note minimale : {test.data.passScore} %.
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

function Result({ test }: { test: MyTest }) {
  const passed = (test.score ?? 0) >= test.passScore;
  return (
    <Alert tone={passed ? 'success' : 'neutral'} title={`Votre note : ${test.score} %`}>
      {passed ? 'Vous avez réussi le test.' : `La note minimale était de ${test.passScore} %.`} L’entreprise voit votre résultat.
    </Alert>
  );
}

const remaining = (expiresAt: string) => Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000));

function Quiz({ test, onDone }: { test: RunningTest; onDone: (result: MyTest) => void }) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [left, setLeft] = useState(() => remaining(test.expiresAt));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoSent = useRef(false);

  const submit = useCallback(async () => {
    setSending(true);
    setError(null);
    try {
      onDone(await testsApi.submit(test.jobId, answers));
    } catch (err) {
      setError(toUiError(err).message);
      setSending(false);
    }
  }, [answers, onDone, test.jobId]);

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
  return (
    <form
      className="panel form"
      onSubmit={(e) => {
        e.preventDefault();
        if (missing && !window.confirm(`${pluralize(missing, 'question')} sans réponse. Envoyer quand même ?`)) return;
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
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" loading={sending}>
        Envoyer mes réponses
      </Button>
    </form>
  );
}
