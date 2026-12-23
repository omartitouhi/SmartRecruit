import { useState } from 'react';
import { dashboardApi } from '../../api/dashboard';
import { supportApi } from '../../api/support';
import { toUiError } from '../../lib/errors';
import { formatDateShort, pluralize, REPORT_REASON_LABEL } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { ReportedJob } from '../../types';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

/** FE-ADMIN-04 : offres signalées, les plus signalées d'abord ; retirer l'offre ou rejeter les signalements. */
export function ReportedJobs() {
  const reported = useAsync(() => supportApi.reportedJobs(), []);
  if (reported.error) return <ErrorState error={reported.error} onRetry={reported.reload} />;
  if (!reported.data) return <SkeletonRows rows={3} />;
  if (!reported.data.length) return <EmptyState title="Aucun signalement en attente">Les offres signalées par les candidats apparaîtront ici.</EmptyState>;
  return (
    <div className="stack">
      {reported.data.map((job) => (
        <ReportCard key={job.jobId} job={job} onDone={() => reported.setData((list) => (list ?? []).filter((j) => j.jobId !== job.jobId))} />
      ))}
    </div>
  );
}

function ReportCard({ job, onDone }: { job: ReportedJob; onDone: () => void }) {
  const notify = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'moderate' | 'dismiss' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: 'moderate' | 'dismiss') {
    if (action === 'moderate' && !reason.trim()) {
      setError('Indiquez le motif du retrait : il est communiqué au recruteur.');
      return;
    }
    setBusy(action);
    setError(null);
    try {
      if (action === 'moderate') await dashboardApi.moderateJob(job.jobId, reason.trim());
      else await supportApi.dismissReports(job.jobId);
      notify(action === 'moderate' ? 'Offre retirée.' : 'Signalements rejetés.');
      onDone();
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(null);
    }
  }

  return (
    <section className="panel" aria-label={job.title}>
      <h2 className="panel__title">
        {job.title} <Tag tone="red">{pluralize(job.count, 'signalement')}</Tag>
      </h2>
      <ul>
        {job.reports.map((r, i) => (
          <li key={i}>
            <span className="cell-strong">{REPORT_REASON_LABEL[r.reason] ?? r.reason}</span> <span className="muted">le {formatDateShort(r.createdAt)}</span>
            {r.comment && <div>{r.comment}</div>}
          </li>
        ))}
      </ul>
      <TextAreaField label="Motif du retrait" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint="Nécessaire pour retirer l’offre, envoyé au recruteur." />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button variant="danger" loading={busy === 'moderate'} disabled={busy !== null} onClick={() => run('moderate')}>
          Retirer l’offre
        </Button>
        <Button variant="ghost" loading={busy === 'dismiss'} disabled={busy !== null} onClick={() => run('dismiss')}>
          Rejeter les signalements
        </Button>
      </div>
    </section>
  );
}
