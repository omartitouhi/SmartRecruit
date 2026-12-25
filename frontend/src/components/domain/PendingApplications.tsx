import { Link } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { jobsApi } from '../../api/jobs';
import { useAuth } from '../../auth/context';
import { useAsync } from '../../lib/useAsync';
import { Alert } from '../ui/States';

/** BE-APP-11 — candidatures qui partiront quand le candidat aura confirmé son adresse ; rien une fois l'adresse vérifiée. */
export function PendingApplications() {
  const waits = useAuth().account?.emailVerified === false;
  const offers = useAsync(
    async () => (waits ? Promise.all((await applicationsApi.pending()).map(({ jobId }) => jobsApi.get(jobId).catch(() => null))) : []),
    [waits],
  );
  if (!offers.data?.length) return null;
  return (
    <div style={{ marginBottom: 'var(--space-5)' }}>
      <Alert tone="warning" title="Candidature en attente de votre confirmation">
        Ouvrez le lien reçu par e-mail : votre candidature part aussitôt.
        <ul>
          {offers.data.map(
            (job) =>
              job && (
                <li key={job.id}>
                  <Link to={`/candidate/jobs/${job.id}`}>{job.title}</Link>
                </li>
              ),
          )}
        </ul>
      </Alert>
    </div>
  );
}
