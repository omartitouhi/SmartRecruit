import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { coachingApi, type PracticeFeedback, type PracticeQuestion } from '../../api/coaching';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { toUiError } from '../../lib/errors';
import { scoreBand } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-INT-05 : simulation d'entretien, une question à la fois, puis le retour de l'IA. */
export function PracticePage() {
  useDocumentTitle('Simulation d’entretien');
  const { jobId = '' } = useParams();
  const [round, setRound] = useState(0);
  const questions = useAsync(() => coachingApi.practice(jobId), [jobId]);

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={`/candidate/jobs/${jobId}`}>Offre</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Simulation d’entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Simulation d’entretien</h1>
          <p className="page-head__text">Vos réponses ne sont ni enregistrées, ni transmises à l’entreprise.</p>
        </div>
      </header>
      {questions.error ? (
        questions.error.status === 422 ? (
          <EmptyState title="Déposez d’abord votre CV" action={<ButtonLink to="/candidate/profile">Ouvrir mon profil</ButtonLink>}>
            Les questions s’appuient sur votre CV et sur l’offre.
          </EmptyState>
        ) : (
          <ErrorState error={questions.error} onRetry={questions.reload} />
        )
      ) : !questions.data ? (
        <PageSkeleton />
      ) : (
        <Practice key={round} jobId={jobId} questions={questions.data} onRestart={() => setRound((r) => r + 1)} />
      )}
    </div>
  );
}

function Practice({ jobId, questions, onRestart }: { jobId: string; questions: PracticeQuestion[]; onRestart: () => void }) {
  const [answers, setAnswers] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [result, setResult] = useState<PracticeFeedback | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const at = answers.length;
  const last = at === questions.length - 1;

  async function next(e: FormEvent) {
    e.preventDefault();
    const all = [...answers, text];
    if (!last) {
      setAnswers(all);
      setText('');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setResult(await coachingApi.feedback(jobId, questions.map(({ question, skills }, i) => ({ question, skills, answer: all[i] }))));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="stack">
        <section className="panel" aria-label="Note globale">
          <p className="detail-score">
            <span className="serif">{result.score}</span>
            <span className="muted"> / 100</span>
          </p>
          <div className="detail-actions">
            <Button onClick={onRestart}>Recommencer</Button>
            <ButtonLink variant="ghost" to={`/candidate/jobs/${jobId}`}>
              Retour à l’offre
            </ButtonLink>
          </div>
        </section>
        {result.answers.map((a, i) => (
          <section key={i} className="panel" aria-label={`Question ${i + 1}`}>
            <h2 className="panel__title">{a.question}</h2>
            <Tag tone={scoreBand(a.score).tone}>{a.score}/100</Tag>
            {a.strengths.length > 0 && <FeedbackList title="Points forts" items={a.strengths} />}
            {a.improvements.length > 0 && <FeedbackList title="À améliorer" items={a.improvements} />}
          </section>
        ))}
      </div>
    );
  }

  return (
    <form className="panel form" onSubmit={next}>
      <p className="muted" aria-live="polite">
        Question {at + 1} sur {questions.length}
      </p>
      <TextAreaField key={at} label={questions[at].question} rows={8} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy}>
          {last ? 'Voir mon bilan' : text.trim() ? 'Question suivante' : 'Passer la question'}
        </Button>
      </div>
    </form>
  );
}

function FeedbackList({ title, items }: { title: string; items: string[] }) {
  return (
    <>
      <h3 className="detail-sub">{title}</h3>
      <ul className="career">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  );
}
