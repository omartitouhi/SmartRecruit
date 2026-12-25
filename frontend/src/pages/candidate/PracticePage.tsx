import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  coachingApi, type NextQuestion, type PracticeExchange, type PracticeOptions, type PracticeQuestion, type PracticeReport, type PracticeSession,
} from '../../api/coaching';
import { PracticeReportView } from '../../components/domain/PracticeReportView';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { toUiError, type UiError } from '../../lib/errors';
import { offerPath, PRACTICE_DIFFICULTY, PRACTICE_TYPE } from '../../lib/practice';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

// Camera, recording and speech: only downloaded by those who start a video interview.
const VideoPractice = lazy(() => import('../../components/domain/VideoPractice'));

/** FE-INT-05 / FE-INT-07 / FE-INT-08 : simulation d'entretien, par écrit ou en appel vidéo avec l'IA, puis le bilan. */
export function PracticePage({ external }: { external?: boolean } = {}) {
  useDocumentTitle('Simulation d’entretien');
  const { jobId = '' } = useParams();
  const [options, setOptions] = useState<PracticeOptions>({ type: 'MIXED', difficulty: 'STANDARD' });
  const [mode, setMode] = useState<'video' | 'written' | null>(null);
  const [exchanges, setExchanges] = useState<PracticeExchange[] | null>(null);
  const questions = useAsync(() => coachingApi.practice(jobId, options, external), [jobId, options, external]);

  function restart() {
    setExchanges(null);
    setMode(null);
  }

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={offerPath(jobId, external)}>Offre</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Simulation d’entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Simulation d’entretien</h1>
          <p className="page-head__text">Rien n’est transmis à l’entreprise, ni enregistré sans votre accord.</p>
        </div>
        {mode === null && (
          <Link className="text-link" to="/candidate/practice">
            Mes bilans
          </Link>
        )}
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
      ) : questions.data.length === 0 ? (
        <EmptyState title="Aucune question pour cette offre" action={<Button onClick={questions.reload}>Réessayer</Button>}>
          L’IA n’a proposé aucune question.
        </EmptyState>
      ) : mode === null ? (
        <Setup options={options} onChange={setOptions} count={questions.data.length} loading={questions.loading} onStart={setMode} />
      ) : exchanges ? (
        <Outcome session={{ ...options, jobId, external, mode: mode === 'video' ? 'VIDEO' : 'WRITTEN', exchanges }} onRestart={restart} />
      ) : mode === 'video' ? (
        <Suspense fallback={<PageSkeleton />}>
          <VideoPractice jobId={jobId} external={external} options={options} questions={questions.data} onDone={setExchanges} onWritten={() => setMode('written')} />
        </Suspense>
      ) : (
        <WrittenPractice jobId={jobId} external={external} options={options} questions={questions.data} onDone={setExchanges} />
      )}
    </div>
  );
}

function Choices<T extends string>({ legend, name, choices, value, onChange }: {
  legend: string;
  name: string;
  choices: Record<T, { label: string; hint: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="fieldset">
      <legend className="field__label">{legend}</legend>
      <div className="choice-group">
        {(Object.keys(choices) as T[]).map((key) => (
          <label className="choice" key={key}>
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
            <span className="choice__title">{choices[key].label}</span>
            <span className="choice__text">{choices[key].hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Setup({ options, onChange, count, loading, onStart }: {
  options: PracticeOptions;
  onChange: (options: PracticeOptions) => void;
  count: number;
  loading: boolean;
  onStart: (mode: 'video' | 'written') => void;
}) {
  return (
    <div className="stack practice-setup">
      <Choices legend="Type d’entretien" name="type" choices={PRACTICE_TYPE} value={options.type} onChange={(type) => onChange({ ...options, type })} />
      <Choices
        legend="Difficulté"
        name="difficulty"
        choices={PRACTICE_DIFFICULTY}
        value={options.difficulty}
        onChange={(difficulty) => onChange({ ...options, difficulty })}
      />
      <div className="practice-modes">
        <section className="panel stack" aria-labelledby="mode-video">
          <h2 className="panel__title" id="mode-video">
            En appel vidéo avec l’IA
          </h2>
          <p>L’IA joue le recruteur : elle pose {count} questions à voix haute, et adapte chacune à ce que vous avez déjà dit.</p>
          <p className="muted">Environ 10 minutes. Caméra et micro conseillés.</p>
          <div className="detail-actions">
            <Button disabled={loading} onClick={() => onStart('video')}>
              Préparer l’appel
            </Button>
          </div>
        </section>
        <section className="panel stack" aria-labelledby="mode-written">
          <h2 className="panel__title" id="mode-written">
            Par écrit
          </h2>
          <p>Le même entretien, à votre rythme, sans caméra ni micro.</p>
          <div className="detail-actions">
            <Button variant="ghost" disabled={loading} onClick={() => onStart('written')}>
              Répondre par écrit
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

function WrittenPractice({ jobId, external, options, questions, onDone }: {
  jobId: string;
  external?: boolean;
  options: PracticeOptions;
  questions: PracticeQuestion[];
  onDone: (exchanges: PracticeExchange[]) => void;
}) {
  const [current, setCurrent] = useState<NextQuestion>({ ...questions[0], followUp: false });
  const [answered, setAnswered] = useState<(NextQuestion & { answer: string })[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'next' | 'finish' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const at = answered.filter((e) => !e.followUp).length + (current.followUp ? 0 : 1);

  async function finish(all: typeof answered) {
    const { answers } = await coachingApi.feedback(jobId, all.map(({ question, skills, followUp, answer }) => ({ question, skills, followUp, answer })), external);
    onDone(all.map((e, i) => {
      const { score, strengths, improvements } = answers[i];
      return { ...e, score, strengths, improvements, seconds: null, presence: null };
    }));
  }

  async function run(action: 'next' | 'finish') {
    setBusy(action);
    setError(null);
    try {
      if (action === 'finish') return await finish(text.trim() ? [...answered, { ...current, answer: text }] : answered);
      const all = [...answered, { ...current, answer: text }];
      const next = await coachingApi.nextQuestion(jobId, options, all, external);
      if (!next) return await finish(all);
      setAnswered(all);
      setCurrent(next);
      setText('');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      className="panel form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void run('next');
      }}
    >
      <p className="muted" aria-live="polite">
        Question {at} sur {questions.length}
        {current.followUp && <span> · relance</span>}
      </p>
      <TextAreaField
        key={answered.length}
        label={current.question}
        rows={8}
        maxLength={3000}
        value={text}
        readOnly={busy !== null}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'next'} disabled={busy !== null}>
          {text.trim() ? 'Envoyer ma réponse' : 'Passer la question'}
        </Button>
        {answered.length > 0 && (
          <Button variant="ghost" loading={busy === 'finish'} disabled={busy !== null} onClick={() => void run('finish')}>
            Terminer et voir mon bilan
          </Button>
        )}
      </div>
    </form>
  );
}

/** Le bilan, que le candidat choisit ou non d'enregistrer. */
function Outcome({ session, onRestart }: { session: PracticeSession; onRestart: () => void }) {
  const report = useAsync<PracticeReport | null>(() => (session.exchanges.length ? coachingApi.practiceReport(session, false) : Promise.resolve(null)), []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<UiError | null>(null);
  const leave = (
    <>
      <Button variant="ghost" onClick={onRestart}>
        Recommencer
      </Button>
      <ButtonLink variant="ghost" to={offerPath(session.jobId, session.external)}>
        Retour à l’offre
      </ButtonLink>
    </>
  );

  async function keep() {
    setSaving(true);
    setError(null);
    try {
      report.setData(await coachingApi.practiceReport(session, true));
    } catch (err) {
      setError(toUiError(err));
    } finally {
      setSaving(false);
    }
  }

  if (!session.exchanges.length) {
    return (
      <EmptyState title="Votre bilan" action={leave}>
        Vous avez quitté l’appel avant de répondre : il n’y a pas de bilan.
      </EmptyState>
    );
  }
  if (report.error) return <ErrorState error={report.error} onRetry={report.reload} />;
  if (!report.data) return <PageSkeleton />;
  return (
    <>
      {error && <Alert tone="error">{error.message}</Alert>}
      <PracticeReportView
        report={report.data}
        actions={
          <>
            {report.data.id ? (
              <p role="status">
                Bilan enregistré, visible par vous seul. <Link to="/candidate/practice">Voir mes bilans</Link>
              </p>
            ) : (
              <>
                <p className="muted">
                  Pour suivre vos progrès, enregistrez ce bilan avec le texte de vos réponses. Le son et l’image ne sont jamais gardés, et vous
                  pouvez le supprimer à tout moment.
                </p>
                <Button loading={saving} onClick={() => void keep()}>
                  Enregistrer mon bilan
                </Button>
              </>
            )}
            {leave}
          </>
        }
      />
    </>
  );
}
