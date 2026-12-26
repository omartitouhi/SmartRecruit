import { useEffect, type MouseEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { callNotesApi, type CallDraft, type CallQuote, type TeamCallNotes } from '../../api/callNotes';
import { candidatesApi } from '../../api/candidates';
import { CallTranscript } from '../../components/domain/CallTranscript';
import { InterviewEvaluationPanel } from '../../components/domain/InterviewEvaluationPanel';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { passageAnchor, suggestedOpinion } from '../../lib/callNotes';
import { formatDate, formatDateTime } from '../../lib/format';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const DRAFT_REFRESH_MS = 5000;

/** FE-NOTES-02 — relire un entretien : résumé et citations par critère à gauche, évaluation du recruteur à droite. */
export function CallNotesPage() {
  useDocumentTitle('Notes de l’entretien');
  const applicationId = useParams().applicationId!;
  const [params] = useSearchParams();
  const round = Number(params.get('round')) || undefined;
  const page = useAsync(async () => {
    const notes = await callNotesApi.ofApplication(applicationId, round);
    const profile = await candidatesApi.getCandidate(notes.candidateId).catch(() => null);
    return { notes, name: profile && !profile.deleted && !profile.anonymous ? `${profile.firstName} ${profile.lastName}` : null };
  }, [applicationId, round]);
  const { setData } = page;
  const pending = page.data?.notes.draftPending ?? false;

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      callNotesApi.ofApplication(applicationId, round).then(
        (notes) => setData((d) => ({ ...d!, notes })),
        () => undefined,
      );
    }, DRAFT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [pending, applicationId, round, setData]);

  if (page.error) {
    return (
      <div className="page">
        {page.error.status === 404 || page.error.status === 403 ? (
          <EmptyState title="Notes introuvables" action={<ButtonLink to="/recruiter/jobs">Retour à mes offres</ButtonLink>}>
            Aucune note n’a été prise, ou elles n’appartiennent pas à votre entreprise.
          </EmptyState>
        ) : (
          <ErrorState error={page.error} onRetry={page.reload} />
        )}
      </div>
    );
  }
  if (!page.data) return <PageSkeleton />;
  const { notes, name } = page.data;
  const { jobId, passages, draft } = notes;
  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to={`/recruiter/jobs/${jobId}/candidates`}>{notes.jobTitle ?? 'Candidatures'}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Notes de l’entretien</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{name ? `Entretien avec ${name}` : 'Notes de l’entretien'}</h1>
          {passages.length > 0 && <p className="page-head__text">{`Le ${formatDateTime(passages[0].saidAt)}`}</p>}
        </div>
        <ButtonLink variant="ghost" to={`/recruiter/jobs/${jobId}/candidates?id=${applicationId}`}>
          Ouvrir la candidature
        </ButtonLink>
      </header>
      {passages.length === 0 ? (
        <EmptyState title={notes.status === 'ERASED' ? 'Notes effacées' : 'Rien n’a encore été noté'}>
          {notes.status === 'ERASED'
            ? 'Le candidat a retiré son accord : le texte et le résumé n’existent plus.'
            : 'Les notes commencent dans la salle, une fois que le candidat a accepté.'}
        </EmptyState>
      ) : (
        <div className="split">
          <div className="stack stack--lg">
            <DraftStatus notes={notes} onAsked={() => setData((d) => ({ ...d!, notes: { ...d!.notes, draftPending: true } }))} />
            {draft && <Draft draft={draft} />}
            <section className="panel stack" aria-labelledby="transcript-title">
              <h2 className="panel__title" id="transcript-title">
                L’échange
              </h2>
              <p className="field__hint">Transcription automatique : un nom ou un terme technique peut être mal écrit.</p>
              <CallTranscript passages={passages} viewer="recruiter" />
            </section>
          </div>
          <aside className="panel sticky stack" aria-label="Votre évaluation">
            <InterviewEvaluationPanel
              applicationId={applicationId}
              round={notes.current ? undefined : notes.round}
              evaluable={notes.current}
              readOnly={!notes.current}
              suggestion={draft ? suggestedOpinion(draft) : undefined}
            />
            <p className="field__hint">{`Notes effacées le ${formatDate(notes.deleteAfter)}. Votre évaluation reste, et ne change pas le statut.`}</p>
          </aside>
        </div>
      )}
    </div>
  );
}

function DraftStatus({ notes, onAsked }: { notes: TeamCallNotes; onAsked: () => void }) {
  const { applicationId, round, draft, draftPending, outdated } = notes;
  const { busy, error, run } = useAction();
  const ask = (label: string) => (
    <Button
      variant={draft ? 'ghost' : 'primary'}
      loading={busy === 'draft'}
      onClick={() =>
        void run('draft', async () => {
          await callNotesApi.prepareDraft(applicationId, round);
          onAsked();
        })
      }
    >
      {label}
    </Button>
  );
  return (
    <>
      {draftPending ? (
        <Alert tone="neutral">Le résumé se prépare, cela peut prendre quelques minutes. Vous pouvez déjà lire l’échange.</Alert>
      ) : !draft ? (
        <Alert tone="info" title="L’échange est prêt à être résumé" action={ask('Préparer le résumé')}>
          L’IA relève les points abordés et cite le candidat pour chaque critère.
        </Alert>
      ) : (
        outdated && <Alert tone="warning" action={ask('Refaire le résumé')}>L’entretien a continué après ce résumé.</Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

/** Mène au passage cité sans changer l'adresse : « Retour » ramène à la page précédente. */
function showPassage(e: MouseEvent, id: string) {
  e.preventDefault();
  const passage = document.getElementById(passageAnchor(id));
  if (!passage) return;
  document.querySelector('.transcript [data-shown]')?.removeAttribute('data-shown');
  passage.dataset.shown = 'true';
  passage.scrollIntoView({ block: 'center' });
}

function Quote({ quote }: { quote: CallQuote }) {
  return (
    <>
      <q translate="no">{quote.text}</q>{' '}
      <a className="transcript__link" href={`#${passageAnchor(quote.passage)}`} onClick={(e) => showPassage(e, quote.passage)}>
        Voir dans l’échange
      </a>
    </>
  );
}

function Draft({ draft }: { draft: CallDraft }) {
  const { points, criteria, asked, leftOut } = draft;
  return (
    <>
      <Alert tone="info" title="Un brouillon, pas une évaluation">
        L’IA ne lit que le texte et ne donne ni note ni recommandation. Elle peut se tromper ou oublier un point : vérifiez dans l’échange.
      </Alert>
      <section className="panel stack" aria-labelledby="points-title">
        <h2 className="panel__title" id="points-title">
          Points abordés
        </h2>
        {points.length === 0 ? (
          <p className="muted">Aucune réponse assez développée pour être résumée.</p>
        ) : (
          <ol className="call-points">
            {points.map((point) => (
              <li key={point.quote.passage + point.quote.text}>
                {point.question && (
                  <p className="muted" translate="no">
                    {point.question}
                  </p>
                )}
                {point.summary && <p translate="no">{point.summary}</p>}
                <p>
                  <Quote quote={point.quote} />
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="panel stack" aria-labelledby="criteria-title">
        <h2 className="panel__title" id="criteria-title">
          Ce qui a été dit sur chaque critère
        </h2>
        {criteria.map(({ key, label, evidence }) => (
          <div key={key} className="call-criterion">
            <h3 className="detail-sub">{label}</h3>
            {evidence.length === 0 ? (
              <p className="muted">Rien trouvé : le sujet n’a peut-être pas été abordé.</p>
            ) : (
              <ul className="career">
                {evidence.map((quote) => (
                  <li key={quote.passage + quote.text}>
                    <Quote quote={quote} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>
      {asked.length > 0 && (
        <section className="panel stack" aria-labelledby="asked-title">
          <h2 className="panel__title" id="asked-title">
            Questions du candidat
          </h2>
          <ul className="career">
            {asked.map((quote) => (
              <li key={quote.passage + quote.text}>
                <Quote quote={quote} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {leftOut > 0 && <p className="muted">{`Phrases sur la vie privée laissées hors du résumé, car elles ne doivent pas compter : ${leftOut}`}</p>}
    </>
  );
}
