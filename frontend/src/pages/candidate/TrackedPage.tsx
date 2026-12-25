import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { trackerApi, type Tracked, type TrackedStatus } from '../../api/tracker';
import { TrackedEvents } from '../../components/domain/TrackedEvents';
import { TrackedLetter } from '../../components/domain/TrackedLetter';
import { TrackedMatchPanel } from '../../components/domain/TrackedMatchPanel';
import { TrackedNotes } from '../../components/domain/TrackedNotes';
import { TrackedOfferForm } from '../../components/domain/TrackedOfferForm';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField } from '../../components/ui/Field';
import { Alert, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { CONTRACT_LABEL, formatDate, formatDay, WORK_MODE_LABEL } from '../../lib/format';
import { practicePath } from '../../lib/practice';
import { inputOf, STATUS_OPTIONS, TRACKED_STATUS } from '../../lib/tracker';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-TRACK-01 à 04 : une offre suivie, avec son statut, ses dates, ses notes et la simulation d'entretien. */
export function TrackedPage() {
  const { trackedId = '' } = useParams();
  const tracked = useAsync(() => trackerApi.get(trackedId), [trackedId]);
  useDocumentTitle(tracked.data?.title ?? 'Mon suivi');
  if (tracked.error) {
    return (
      <div className="page page--doc">
        <ErrorState error={tracked.error} onRetry={tracked.error.status === 404 ? undefined : tracked.reload} />
        <p>
          <Link to="/candidate/tracker">Revenir à mon suivi</Link>
        </p>
      </div>
    );
  }
  return tracked.data ? <TrackedView tracked={tracked.data} onChange={tracked.setData} /> : <PageSkeleton />;
}

function TrackedView({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const navigate = useNavigate();
  const notify = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<'status' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { id, title } = tracked;

  async function run(action: 'status' | 'remove', work: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  const move = (status: TrackedStatus) => run('status', async () => onChange(await trackerApi.move(id, status)));

  function remove() {
    if (!window.confirm(`Supprimer « ${title} » de votre suivi, avec ses notes et ses dates ?`)) return;
    void run('remove', async () => {
      await trackerApi.remove(id);
      notify('Offre retirée de votre suivi.');
      navigate('/candidate/tracker', { replace: true });
    });
  }

  const facts: [string, string | null][] = [
    ['Contrat', tracked.contractType && CONTRACT_LABEL[tracked.contractType]],
    ['Mode de travail', tracked.workMode && WORK_MODE_LABEL[tracked.workMode]],
    ['Salaire', tracked.salary],
    ['Trouvée sur', tracked.source],
    ['Date limite', tracked.deadline && formatDay(tracked.deadline)],
    ['Candidature envoyée le', tracked.appliedOn && formatDay(tracked.appliedOn)],
  ];

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/tracker">Mon suivi</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{title}</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{title}</h1>
          <p className="page-head__text">{[tracked.company, tracked.location].filter(Boolean).join(' · ') || 'Entreprise non précisée'}</p>
        </div>
        <div className="detail-actions">
          <ButtonLink to={practicePath(id, true)}>M’entraîner à l’entretien</ButtonLink>
          {tracked.url && (
            <a className="btn btn--ghost" href={tracked.url} target="_blank" rel="noreferrer noopener">
              Ouvrir l’offre
            </a>
          )}
        </div>
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="split">
        <div className="stack">
          {editing ? (
            <TrackedOfferForm
              initial={inputOf(tracked)}
              submitLabel="Enregistrer"
              onCancel={() => setEditing(false)}
              onSubmit={async (input) => {
                onChange(await trackerApi.update(id, input));
                setEditing(false);
              }}
            />
          ) : (
            <section className="panel" aria-labelledby="tracked-offer">
              <div className="panel__head">
                <h2 className="panel__title" id="tracked-offer">
                  L’offre
                </h2>
                <Button variant="quiet" onClick={() => setEditing(true)}>
                  Modifier
                </Button>
              </div>
              <dl className="tracked-facts">
                {facts.filter(([, value]) => value).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {tracked.skills.length > 0 && (
                <div className="tag-list" role="group" aria-label="Compétences demandées">
                  {tracked.skills.map((s) => (
                    <Tag key={s}>{s}</Tag>
                  ))}
                </div>
              )}
              {tracked.description ? (
                <details className="tracked-text">
                  <summary>Lire le texte de l’offre</summary>
                  <p className="offer-letter" translate="no">{tracked.description}</p>
                </details>
              ) : (
                <p className="muted">Ajoutez le texte de l’offre pour le garder et préparer votre entretien.</p>
              )}
            </section>
          )}
          {/* A score of the offer as it was would mislead after a change. */}
          <TrackedMatchPanel key={[title, tracked.description, ...tracked.skills].join()} id={id} />
          <TrackedLetter tracked={tracked} onChange={onChange} />
          <TrackedNotes tracked={tracked} onChange={onChange} />
        </div>
        <div className="stack">
          <section className="panel stack" aria-labelledby="tracked-status">
            <h2 className="panel__title" id="tracked-status">
              Où en êtes-vous ?
            </h2>
            <SelectField label="Statut" options={STATUS_OPTIONS} value={tracked.status} disabled={busy === 'status'}
              onChange={(e) => void move(e.target.value as TrackedStatus)} />
            <ol className="tracked-history" aria-label="Historique">
              {tracked.statusHistory.map((h, i) => (
                <li key={`${h.changedAt}-${i}`}>
                  <span>{TRACKED_STATUS[h.status].label}</span>
                  <span className="muted">{formatDate(h.changedAt)}</span>
                </li>
              ))}
            </ol>
          </section>
          <TrackedEvents tracked={tracked} onChange={onChange} />
          <div>
            <Button variant="danger" loading={busy === 'remove'} onClick={remove}>
              Supprimer de mon suivi
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
