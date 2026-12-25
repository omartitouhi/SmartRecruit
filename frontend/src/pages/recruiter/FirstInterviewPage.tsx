import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { candidatesApi } from '../../api/candidates';
import { firstInterviewsApi } from '../../api/firstInterviews';
import { FirstInterviewNoteView } from '../../components/domain/FirstInterviewNotes';
import { RecordedAnswer } from '../../components/domain/RecordedAnswer';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { REVIEW_MAX } from '../../lib/firstInterview';
import { formatDate, formatDateTime } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { TeamFirstInterview } from '../../types';

const NOTES_REFRESH_MS = 5000;

/** FE-AIINT-03 — lire les réponses d'un candidat, les notes de l'IA par critère, puis donner son propre avis. */
export function FirstInterviewPage() {
  useDocumentTitle('Premier entretien');
  const applicationId = useParams().applicationId!;
  const page = useAsync(async () => {
    const interview = await firstInterviewsApi.ofApplication(applicationId);
    const profile = await candidatesApi.getCandidate(interview.candidateId).catch(() => null);
    return { interview, name: profile && !profile.deleted && !profile.anonymous ? `${profile.firstName} ${profile.lastName}` : null };
  }, [applicationId]);
  const pending = page.data?.interview.notesPending ?? false;
  const { setData } = page;

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      firstInterviewsApi.ofApplication(applicationId).then(
        (interview) => setData((d) => ({ ...d!, interview })),
        () => undefined,
      );
    }, NOTES_REFRESH_MS);
    return () => clearInterval(timer);
  }, [pending, applicationId, setData]);

  if (page.error) {
    return (
      <div className="page">
        {page.error.status === 404 || page.error.status === 403 ? (
          <EmptyState title="Entretien introuvable" action={<ButtonLink to="/recruiter/jobs">Retour à mes offres</ButtonLink>}>
            Il n’existe pas, ou n’appartient pas à votre entreprise.
          </EmptyState>
        ) : (
          <ErrorState error={page.error} onRetry={page.reload} />
        )}
      </div>
    );
  }
  if (!page.data) return <PageSkeleton />;
  const { interview, name } = page.data;
  const { jobId, status, mode, deleteAfter, completedAt } = interview;
  const file = `/recruiter/jobs/${jobId}/candidates?id=${applicationId}`;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={`/recruiter/jobs/${jobId}/candidates`}>{interview.jobTitle ?? 'Candidatures'}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Premier entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{name ? `Premier entretien de ${name}` : 'Premier entretien'}</h1>
          {status === 'COMPLETED' && (
            <p className="page-head__text">
              {mode === 'AI' ? 'Avec l’IA' : 'Sans IA, au choix du candidat'}
              <span>{` · terminé le ${formatDateTime(completedAt)}`}</span>
            </p>
          )}
        </div>
        <ButtonLink variant="ghost" to={file}>
          Ouvrir la candidature
        </ButtonLink>
      </header>
      {status !== 'COMPLETED' ? (
        <EmptyState title={status === 'ERASED' ? 'Réponses effacées' : 'Entretien pas encore terminé'}>
          {status === 'ERASED'
            ? 'La durée de conservation est passée, ou le candidat a retiré son accord.'
            : 'Vous lirez les réponses une fois que le candidat les aura toutes envoyées.'}
        </EmptyState>
      ) : (
        <div className="split">
          <Transcript interview={interview} />
          <aside className="panel sticky stack" aria-label="Votre avis">
            <ReviewForm interview={interview} onSaved={(saved) => setData((d) => ({ ...d!, interview: saved }))} />
            <p className="field__hint">{`Réponses et avis effacés le ${formatDate(deleteAfter)}. Cet avis ne change pas le statut : décidez depuis la candidature.`}</p>
          </aside>
        </div>
      )}
    </div>
  );
}

function Transcript({ interview }: { interview: TeamFirstInterview }) {
  const { applicationId, questions, exchanges, notes, notesPending, mode, anonymous } = interview;
  const all = exchanges.map((e, step) => ({ ...e, step }));
  return (
    <div className="stack stack--lg">
      {mode === 'AI' ? (
        <Alert tone="info" title="Une aide à la lecture, pas une note du candidat">
          L’IA dit si une réponse contient une situation, une action ou un résultat, et cite les passages. Elle ne lit que le texte, jamais la
          voix, l’émotion, la personnalité ou l’apparence. Elle peut se tromper : lisez les réponses.
        </Alert>
      ) : (
        <Alert tone="info">Le candidat a choisi de répondre sans IA : ses réponses n’ont pas été analysées. Ce choix ne doit pas compter contre lui.</Alert>
      )}
      {notesPending && <Alert tone="neutral">Les notes par critère se préparent. Vous pouvez déjà lire les réponses.</Alert>}
      {anonymous && mode === 'AI' && <p className="muted">Recrutement anonyme : les enregistrements restent masqués tant que l’identité l’est.</p>}
      {questions.map(({ criterion }, at) => {
        const note = notes?.criteria[at];
        return (
          <section key={criterion} className="panel stack" aria-label={criterion}>
            <h2 className="panel__title">{criterion}</h2>
            {all.filter((e) => e.question === at).map((e) => (
              <div key={e.step} className="first-interview__exchange">
                <p className="cell-strong">
                  {e.followUp && <span className="muted">Relance · </span>}
                  <span>{e.text}</span>
                </p>
                <p className={e.answer ? 'first-interview__answer' : 'muted'}>{e.answer || 'Question passée'}</p>
                {e.recorded && <RecordedAnswer applicationId={applicationId} step={e.step} />}
              </div>
            ))}
            {note && <FirstInterviewNoteView note={note} />}
          </section>
        );
      })}
    </div>
  );
}

function ReviewForm({ interview, onSaved }: { interview: TeamFirstInterview; onSaved: (saved: TeamFirstInterview) => void }) {
  const notify = useToast();
  const { review } = interview;
  const criteria = interview.questions.map((q) => q.criterion);
  const [ratings, setRatings] = useState<Record<string, number>>(review?.ratings ?? {});
  const [comment, setComment] = useState(review?.comment ?? '');
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const incomplete = criteria.some((c) => !ratings[c]);
    setMissing(incomplete);
    if (incomplete) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await firstInterviewsApi.review(interview.applicationId, ratings, comment.trim() || null));
      notify('Avis enregistré.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-label="Votre avis">
      <div>
        <h2 className="panel__title">Votre avis</h2>
        {review && <p className="panel__sub">{`Enregistré le ${formatDateTime(review.reviewedAt)}`}</p>}
      </div>
      <div className="evaluation__grid">
        {criteria.map((c) => (
          <div key={c} className="evaluation__row evaluation__row--stack">
            <span>{c}</span>
            <span className="segmented" role="group" aria-label={`${c}, note de 1 à 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className="segmented__item"
                  aria-pressed={ratings[c] === n}
                  aria-label={`${c} : ${n} sur 5`}
                  onClick={() => {
                    setRatings((r) => ({ ...r, [c]: n }));
                    setMissing(false);
                  }}
                >
                  {n}
                </button>
              ))}
            </span>
          </div>
        ))}
        {missing && (
          <p className="field__error" role="alert">
            Notez chaque critère de 1 à 5.
          </p>
        )}
      </div>
      <TextAreaField label="Commentaire pour l’équipe (facultatif)" rows={4} maxLength={REVIEW_MAX} value={comment} onChange={(e) => setComment(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <span>
        <Button type="submit" loading={busy}>
          {review ? 'Modifier mon avis' : 'Enregistrer mon avis'}
        </Button>
      </span>
    </form>
  );
}
