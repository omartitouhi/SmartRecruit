import { useState } from 'react';
import { applicationsApi } from '../../api/applications';
import { dashboardApi } from '../../api/dashboard';
import { jobsApi } from '../../api/jobs';
import { downloadBlob, slugify } from '../../lib/csv';
import { toUiError } from '../../lib/errors';
import { APPLICATION_STATUS, formatDays, formatInt, isoDay } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { FunnelChart } from '../charts/FunnelChart';
import { Button } from '../ui/Button';
import { SelectField } from '../ui/Field';
import { Alert, ErrorState, SkeletonRows } from '../ui/States';

/** FE-DASH-03 : passage d'une étape à l'autre et délai d'embauche, par offre ; export CSV de l'offre choisie. */
export function HiringFunnelPanel({ companyId }: { companyId: string }) {
  const [jobId, setJobId] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }).then((page) => page.content.filter((j) => j.status !== 'DRAFT'), () => []), [companyId]);
  const funnel = useAsync(() => dashboardApi.funnel(companyId, jobId || undefined), [companyId, jobId]);
  const job = jobs.data?.find((j) => j.id === jobId);

  async function exportCsv() {
    if (!job) return;
    setExporting(true);
    setError(null);
    try {
      downloadBlob(`candidatures-${slugify(job.title)}-${isoDay()}.csv`, await applicationsApi.exportCsv(job.id));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="panel chart" aria-labelledby="hiring-title">
      <h2 className="panel__title" id="hiring-title">
        Passage entre les étapes
      </h2>
      <div className="chart__controls">
        <SelectField label="Offre" placeholder="Toutes les offres" value={jobId} onChange={(e) => setJobId(e.target.value)} options={(jobs.data ?? []).map((j) => ({ value: j.id, label: j.title }))} />
        <Button variant="ghost" disabled={!job} loading={exporting} onClick={exportCsv}>
          Exporter en CSV
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {funnel.error ? (
        <ErrorState error={funnel.error} onRetry={funnel.reload} />
      ) : !funnel.data ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          <FunnelChart
            stages={funnel.data.steps.map((s) => ({ key: s.status, label: APPLICATION_STATUS[s.status].label, value: s.reached, rate: s.conversionRate }))}
          />
          <p className="muted chart__note">
            Délai moyen d’embauche : {funnel.data.averageTimeToHireDays === null ? 'pas encore d’embauche' : formatDays(funnel.data.averageTimeToHireDays)}. Non retenues :{' '}
            {formatInt(funnel.data.rejected)}.
          </p>
        </>
      )}
    </section>
  );
}
