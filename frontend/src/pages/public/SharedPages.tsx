import type { ReactNode } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/context';
import { PageSkeleton } from '../../components/ui/States';
import { companyPath, jobPath, type Audience } from '../../lib/audience';
import { CompanyPage } from '../candidate/CompanyPage';
import { JobDetailPage } from '../candidate/JobDetailPage';

/** FE-JOB-06 — page ouverte par un lien partagé : le candidat connecté la retrouve dans son espace. */
function Shared({ candidatePath, children }: { candidatePath: string; children: (audience: Audience) => ReactNode }) {
  const { status, account } = useAuth();
  if (status === 'loading') return <PageSkeleton />;
  if (account?.role === 'CANDIDATE') return <Navigate to={candidatePath} replace />;
  return children(account ? 'member' : 'visitor');
}

export function SharedJobPage() {
  const { jobId = '' } = useParams();
  return <Shared candidatePath={jobPath(jobId, 'candidate')}>{(audience) => <JobDetailPage audience={audience} />}</Shared>;
}

export function SharedCompanyPage() {
  const { companyId = '' } = useParams();
  return <Shared candidatePath={companyPath(companyId, 'candidate')}>{(audience) => <CompanyPage audience={audience} />}</Shared>;
}
