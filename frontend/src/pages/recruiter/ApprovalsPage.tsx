import { useState } from 'react';
import { Link } from 'react-router-dom';
import { jobsApi } from '../../api/jobs';
import { ActionError } from '../../components/domain/ActionError';
import { JobDescription } from '../../components/domain/JobDescription';
import { JobMeta } from '../../components/domain/JobMeta';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError, type UiError } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { Job } from '../../types';

/** FE-JOB-18 : les offres des membres qui attendent l'accord d'un propriétaire. */
export function ApprovalsPage() {
  useDocumentTitle('Offres à valider');
  const jobs = useAsync(() => jobsApi.pendingApproval(), []);

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Offres à valider</h1>
          <p className="page-head__text">Une offre validée est publiée tout de suite, ou à la date prévue.</p>
        </div>
        <Link className="text-link" to="/recruiter/jobs">
          Toutes les offres
        </Link>
      </header>
      {jobs.error ? (
        <ErrorState error={jobs.error} onRetry={jobs.reload} />
      ) : !jobs.data ? (
        <div className="panel">
          <SkeletonRows rows={3} />
        </div>
      ) : jobs.data.length === 0 ? (
        <EmptyState title="Aucune offre en attente">Les offres à valider apparaissent ici et dans vos notifications.</EmptyState>
      ) : (
        <div className="stack">
          {jobs.data.map((job) => (
            <Pending key={job.id} job={job} onDecided={() => jobs.setData((list) => (list ?? []).filter((j) => j.id !== job.id))} />
          ))}
        </div>
      )}
    </div>
  );
}

function Pending({ job, onDecided }: { job: Job; onDecided: () => void }) {
  const notify = useToast();
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | UiError | null>(null);

  async function decide(approved: boolean) {
    if (!approved && !reason.trim()) {
      setError('Expliquez ce qui est à revoir.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const decided = await jobsApi.decideApproval(job.id, approved, approved ? undefined : reason.trim());
      notify(!approved ? 'Offre renvoyée à son auteur.' : decided.status === 'PUBLISHED' ? 'Offre publiée.' : 'Offre validée : elle sera publiée à la date prévue.');
      onDecided();
    } catch (err) {
      setError(toUiError(err));
      setBusy(false);
    }
  }

  return (
    <section className="panel stack" aria-label={job.title}>
      <div>
        <h2 className="panel__title">{job.title}</h2>
        <JobMeta
          location={job.location}
          contractType={job.contractType}
          experienceLevel={job.experienceLevel}
          workMode={job.workMode}
          salaryMin={job.salaryMin}
          salaryMax={job.salaryMax}
          category={job.category}
        />
        {job.publishAt && <p className="muted">Publication prévue le {formatDateTime(job.publishAt)}</p>}
      </div>
      <details>
        <summary className="text-link">Lire l’offre</summary>
        <JobDescription job={job} />
      </details>
      {refusing && (
        <TextAreaField
          label="Ce qui est à revoir"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          hint="Envoyé à l’auteur de l’offre."
          autoFocus
        />
      )}
      {error && <ActionError error={error} />}
      <div className="detail-actions">
        {refusing ? (
          <>
            <Button variant="danger" loading={busy} onClick={() => decide(false)}>
              Renvoyer l’offre
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRefusing(false)}>
              Annuler
            </Button>
          </>
        ) : (
          <>
            <Button loading={busy} onClick={() => decide(true)}>
              Valider
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRefusing(true)}>
              Demander des changements
            </Button>
            <ButtonLink variant="quiet" to={`/recruiter/jobs/${job.id}/edit`}>
              Modifier
            </ButtonLink>
          </>
        )}
      </div>
    </section>
  );
}
