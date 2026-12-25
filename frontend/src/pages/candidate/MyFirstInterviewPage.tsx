import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { coachingApi } from '../../api/coaching';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { FirstInterviewNoteView } from '../../components/domain/FirstInterviewNotes';
import { FirstInterviewTalk } from '../../components/domain/FirstInterviewTalk';
import { RecordedAnswer } from '../../components/domain/RecordedAnswer';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { ANSWER_MAX } from '../../lib/firstInterview';
import { formatDate, formatDateTimeLong, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { FirstInterviewMode, MyFirstInterview } from '../../types';

/** FE-AIINT-02 — l'invitation et son accord, l'entretien avec l'IA ou le formulaire, puis les réponses envoyées. */
export function MyFirstInterviewPage() {
  useDocumentTitle('Premier entretien');
  const applicationId = useParams().applicationId!;
  const page = useAsync(async () => {
    const [interview, speech] = await Promise.all([
      firstInterviewsApi.my(applicationId),
      coachingApi.videoStatus().then((s) => s.speech, () => false),
    ]);
    return { interview, speech };
  }, [applicationId]);

  if (page.error) {
    return (
      <div className="page">
        {page.error.status === 404 ? (
          <EmptyState title="Aucun premier entretien pour cette candidature" action={<ButtonLink to="/candidate/applications">Mes candidatures</ButtonLink>}>
            Vous serez prévenu si l’entreprise vous y invite.
          </EmptyState>
        ) : (
          <ErrorState error={page.error} onRetry={page.reload} />
        )}
      </div>
    );
  }
  if (!page.data) return <PageSkeleton />;
  const { interview, speech } = page.data;
  const replace = (next: MyFirstInterview) => page.setData((d) => ({ ...d!, interview: next }));
  const { status, open, expired, expiresAt, deleteAfter } = interview;
  const canWithdraw = interview.mode === 'AI' && status !== 'ERASED';

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={`/candidate/applications?id=${applicationId}`}>Mes candidatures</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Premier entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Premier entretien</h1>
          <p className="page-head__text">
            {interview.jobTitle}
            {open && <span>{` · à terminer avant le ${formatDateTimeLong(expiresAt)}`}</span>}
          </p>
        </div>
      </header>
      <div className="stack stack--lg">
        {open && status === 'INVITED' && <Invitation interview={interview} speech={speech} onStart={replace} />}
        {interview.current && (
          <FirstInterviewTalk interview={interview} speech={speech} onChange={replace} />
        )}
        {interview.form && <WithoutAi interview={interview} onSent={replace} />}
        {expired && <Alert tone="neutral" title="Le délai est dépassé">Écrivez à l’entreprise depuis votre candidature : elle peut vous redonner du temps.</Alert>}
        {!open && !expired && (status === 'INVITED' || status === 'IN_PROGRESS') && (
          <Alert tone="neutral">Votre candidature n’est plus en cours : il n’y a plus rien à faire ici.</Alert>
        )}
        {status === 'ERASED' && <Alert tone="neutral" title="Réponses effacées">L’entreprise ne peut plus les lire.</Alert>}
        {status === 'COMPLETED' && (
          <Alert tone="success" title="Vos réponses sont envoyées">
            {`Un recruteur les lit et décide. Elles seront effacées le ${formatDate(deleteAfter)}.`}
          </Alert>
        )}
        {status !== 'ERASED' && interview.exchanges.length > 0 && <Answers interview={interview} />}
        {canWithdraw && <Withdrawal interview={interview} onWithdrawn={replace} />}
      </div>
    </div>
  );
}

function Invitation({ interview, speech, onStart }: { interview: MyFirstInterview; speech: boolean; onStart: (next: MyFirstInterview) => void }) {
  const [mode, setMode] = useState<FirstInterviewMode | null>(interview.withoutAiOnly ? 'WITHOUT_AI' : null);
  const [consent, setConsent] = useState(false);
  const [voice, setVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { questions, followUps, retentionDays, anonymous, withoutAiOnly } = interview;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode) return setError('Choisissez comment répondre.');
    if (mode === 'AI' && !consent) return setError('Cochez votre accord, ou choisissez de répondre sans IA.');
    setBusy(true);
    setError(null);
    try {
      onStart(await firstInterviewsApi.start(interview.applicationId, mode, mode === 'AI' && speech && voice));
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate aria-label="Choisir comment répondre">
      {withoutAiOnly ? (
        <p>Vous avez retiré votre accord et vos réponses sont effacées. Vous pouvez encore répondre aux mêmes questions, sans IA.</p>
      ) : (
        <>
          <p>
            {`${pluralize(questions, 'question')}, les mêmes pour tous les candidats. Répondez quand vous voulez, en une ou plusieurs fois.`}
          </p>
          <fieldset className="fieldset stack">
            <legend className="field__label">Comment voulez-vous répondre ?</legend>
            <div className="choice-group">
              <label className="choice">
                <input type="radio" name="mode" checked={mode === 'AI'} onChange={() => setMode('AI')} />
                <span className="choice__title">Avec l’IA</span>
                <span className="choice__text">
                  {followUps > 0
                    ? 'Elle pose les questions une par une et relance si une réponse est incomplète.'
                    : 'Elle pose les questions une par une.'}
                </span>
              </label>
              <label className="choice">
                <input type="radio" name="mode" checked={mode === 'WITHOUT_AI'} onChange={() => setMode('WITHOUT_AI')} />
                <span className="choice__title">Sans IA</span>
                <span className="choice__text">Les mêmes questions sur un formulaire, lu seulement par une personne. Ce choix ne vous désavantage pas.</span>
              </label>
            </div>
          </fieldset>
        </>
      )}
      {mode === 'AI' && (
        <div className="stack">
          <h2 className="panel__title">Ce que l’IA fait, et ne fait pas</h2>
          <ul className="career">
            <li>Elle relève dans vos réponses des passages utiles pour chaque critère. Elle ne donne pas de note globale et ne décide rien.</li>
            <li>Elle ne lit que le texte. Votre voix, vos émotions, votre personnalité et votre apparence ne sont jamais évaluées.</li>
            <li>Elle tourne sur les serveurs de SmartRecruit : vos réponses ne partent pas vers un service extérieur.</li>
            <li>{`Le recruteur lit la transcription et les notes. Tout est effacé ${retentionDays} jours après l’entretien.`}</li>
            <li>Vous pouvez retirer votre accord à tout moment : tout est alors effacé aussitôt.</li>
          </ul>
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>J’accepte de passer cet entretien avec une IA et que mes réponses soient analysées ainsi.</span>
          </label>
          {speech ? (
            <label className="check">
              <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} />
              <span>
                {anonymous
                  ? 'J’accepte aussi l’enregistrement de ma voix, pour répondre à voix haute (facultatif). Le recruteur ne peut l’écouter qu’une fois votre identité révélée.'
                  : 'J’accepte aussi l’enregistrement de ma voix, pour répondre à voix haute (facultatif). Le recruteur peut l’écouter.'}
              </span>
            </label>
          ) : (
            <p className="muted">Vous répondrez par écrit : la transcription de la voix n’est pas installée sur cette plateforme.</p>
          )}
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <span>
        <Button type="submit" size="lg" loading={busy}>
          {mode === 'WITHOUT_AI' ? 'Ouvrir le formulaire' : 'Commencer l’entretien'}
        </Button>
      </span>
    </form>
  );
}

const draftKey = (applicationId: string) => `first-interview-draft:${applicationId}`;

function readDraft(applicationId: string, size: number): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(draftKey(applicationId)) ?? 'null');
    if (Array.isArray(saved) && saved.length === size) return saved.map(String);
  } catch {
    // Storage blocked: start from an empty form.
  }
  return Array<string>(size).fill('');
}

function WithoutAi({ interview, onSent }: { interview: MyFirstInterview; onSent: (next: MyFirstInterview) => void }) {
  const { applicationId } = interview;
  const questions = interview.form!;
  const [answers, setAnswers] = useState(() => readDraft(applicationId, questions.length));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function write(at: number, value: string) {
    const next = answers.map((a, i) => (i === at ? value : a));
    setAnswers(next);
    try {
      sessionStorage.setItem(draftKey(applicationId), JSON.stringify(next));
    } catch {
      // The answers stay on screen.
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (answers.every((a) => !a.trim())) return setError('Répondez à au moins une question.');
    setBusy(true);
    setError(null);
    try {
      const next = await firstInterviewsApi.submitForm(applicationId, answers.map((a) => a.trim()));
      try {
        sessionStorage.removeItem(draftKey(applicationId));
      } catch {
        // Nothing was kept.
      }
      onSent(next);
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate aria-label="Répondre sans IA">
      <p className="muted">Aucune IA ne lit ces réponses. Elles partent toutes ensemble, quand vous les envoyez.</p>
      {questions.map(({ criterion, text }, at) => (
        <TextAreaField
          key={criterion}
          label={text}
          hint={criterion}
          rows={6}
          maxLength={ANSWER_MAX}
          value={answers[at]}
          disabled={busy}
          onChange={(e) => write(at, e.target.value)}
        />
      ))}
      {error && <Alert tone="error">{error}</Alert>}
      <span>
        <Button type="submit" loading={busy}>
          Envoyer mes réponses
        </Button>
      </span>
    </form>
  );
}

function Answers({ interview }: { interview: MyFirstInterview }) {
  const { applicationId, exchanges, notes, status } = interview;
  return (
    <section className="panel stack" aria-labelledby="answers-title">
      <h2 className="panel__title" id="answers-title">
        Vos réponses
      </h2>
      <ol className="first-interview__answers">
        {exchanges.map((e) => (
          <li key={e.step}>
            <p className="cell-strong">{e.text}</p>
            <p className={e.answer ? 'first-interview__answer' : 'muted'}>{e.answer || 'Question passée'}</p>
            {e.recorded && <RecordedAnswer applicationId={applicationId} step={e.step} />}
          </li>
        ))}
      </ol>
      {status === 'COMPLETED' && notes && (
        <details>
          <summary>Ce que l’IA a relevé pour le recruteur</summary>
          {notes.criteria.map((note) => (
            <div key={note.criterion}>
              <h3 className="detail-sub">{note.criterion}</h3>
              <FirstInterviewNoteView note={note} />
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function Withdrawal({ interview, onWithdrawn }: { interview: MyFirstInterview; onWithdrawn: (next: MyFirstInterview) => void }) {
  const notify = useToast();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function withdraw() {
    setBusy(true);
    setError(null);
    try {
      const next = await firstInterviewsApi.withdrawConsent(interview.applicationId);
      notify('Accord retiré : vos réponses sont effacées.');
      onWithdrawn(next);
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(false);
    }
  }

  return (
    <section className="stack" aria-label="Votre accord">
      <p className="muted">{`Vous avez accepté l’entretien avec l’IA le ${formatDateTimeLong(interview.consentAt)}.`}</p>
      {asking ? (
        <span className="confirm-inline">
          <span>Effacer toutes vos réponses, enregistrements et notes ?</span>
          <Button variant="danger" loading={busy} onClick={withdraw}>
            Oui, tout effacer
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
            Garder
          </Button>
        </span>
      ) : (
        <span>
          <Button variant="quiet" onClick={() => setAsking(true)}>
            Retirer mon accord
          </Button>
        </span>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}
