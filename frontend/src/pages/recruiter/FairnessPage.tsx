import { useState } from 'react';
import { fairnessApi } from '../../api/fairness';
import { jobsApi } from '../../api/jobs';
import { FairnessReportView } from '../../components/domain/FairnessReportView';
import { HumanReviewQueue } from '../../components/domain/HumanReviewQueue';
import { NoCompany } from '../../components/domain/NoCompany';
import { PeriodFilter } from '../../components/domain/PeriodFilter';
import { SelectField } from '../../components/ui/Field';
import { ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { periodOf } from '../../lib/period';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';

/** FE-FAIR-02/03 — centre d'équité de l'IA de l'entreprise. */
export function FairnessPage() {
  useDocumentTitle('Équité de l’IA');
  const company = useMyCompany();
  if (company.error) {
    return (
      <div className="page">
        <ErrorState error={company.error} onRetry={company.reload} />
      </div>
    );
  }
  if (company.loading) return <PageSkeleton />;
  return company.data ? <CompanyFairness /> : <NoCompany />;
}

function CompanyFairness() {
  const [days, setDays] = useState('');
  const [jobId, setJobId] = useState('');
  // The offers only feed the filter: the page stays usable without them.
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }).then((p) => p.content, () => []), []);
  const report = useAsync(() => fairnessApi.report({ ...periodOf(days), ...(jobId ? { jobId } : {}) }), [days, jobId]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Équité de l’IA</h1>
          <p className="page-head__text">
            Le score et vos décisions traitent-ils de la même façon les candidats selon leur formation, leur lieu et leur expérience ?
          </p>
        </div>
      </header>

      <HumanReviewQueue jobId={jobId} onAnswered={report.reload} />

      <div className="toolbar panel">
        <PeriodFilter value={days} onChange={setDays} />
        <SelectField
          label="Offre"
          placeholder="Toutes les offres"
          value={jobId}
          onChange={(e) => setJobId(e.target.value)}
          options={(jobs.data ?? []).map((j) => ({ value: j.id, label: j.title }))}
        />
      </div>

      {report.error ? (
        <ErrorState error={report.error} onRetry={report.reload} />
      ) : !report.data ? (
        <div className="panel">
          <SkeletonRows rows={5} />
        </div>
      ) : (
        <FairnessReportView report={report.data} />
      )}
    </div>
  );
}
