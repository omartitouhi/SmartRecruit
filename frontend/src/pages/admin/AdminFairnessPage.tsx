import { useState } from 'react';
import { fairnessApi } from '../../api/fairness';
import { FairnessReportView } from '../../components/domain/FairnessReportView';
import { PeriodFilter } from '../../components/domain/PeriodFilter';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { periodOf } from '../../lib/period';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-FAIR-02 — la même comparaison sur toutes les entreprises ; elles seules répondent aux revues humaines. */
export function AdminFairnessPage() {
  useDocumentTitle('Équité de l’IA');
  const [days, setDays] = useState('');
  const report = useAsync(() => fairnessApi.report(periodOf(days)), [days]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Équité de l’IA</h1>
          <p className="page-head__text">Scores et décisions de toutes les entreprises, comparés selon la formation, le lieu et l’expérience.</p>
        </div>
      </header>
      <div className="toolbar panel">
        <PeriodFilter value={days} onChange={setDays} />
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
