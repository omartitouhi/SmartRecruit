import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { coachingApi, type PracticeReportSummary } from '../../api/coaching';
import { PracticeReportView } from '../../components/domain/PracticeReportView';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { toUiError } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { practicePath, PRACTICE_CRITERION, PRACTICE_DIFFICULTY, PRACTICE_TYPE } from '../../lib/practice';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

/** FE-INT-08 : les bilans de simulation que le candidat a gardés, pour suivre ses progrès. */
export function PracticeReportsPage() {
  useDocumentTitle('Mes entraînements');
  const reports = useAsync(() => coachingApi.savedReports(), []);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(report: PracticeReportSummary) {
    if (!window.confirm(`Supprimer le bilan du ${formatDate(report.createdAt)} ?`)) return;
    setRemoving(report.id);
    setError(null);
    try {
      await coachingApi.deleteReport(report.id);
      reports.setData((all) => (all ?? []).filter((r) => r.id !== report.id));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mes entraînements</h1>
          <p className="page-head__text">Vos bilans de simulation d’entretien. Vous seul pouvez les voir.</p>
        </div>
      </header>
      {error && <Alert tone="error">{error}</Alert>}
      {reports.error ? (
        <ErrorState error={reports.error} onRetry={reports.reload} />
      ) : !reports.data ? (
        <PageSkeleton />
      ) : reports.data.length === 0 ? (
        <EmptyState title="Aucun bilan enregistré" action={<ButtonLink to="/candidate/jobs">Choisir une offre</ButtonLink>}>
          Ouvrez une offre, puis « M’entraîner à l’entretien ». À la fin, enregistrez votre bilan pour le retrouver ici.
        </EmptyState>
      ) : (
        <ul className="practice-history">
          {reports.data.map((r) => (
            <li key={r.id} className="panel">
              <div className="practice-history__head">
                <h2 className="panel__title">
                  <Link to={`/candidate/practice/reports/${r.id}`}>{r.jobTitle ?? 'Offre sans titre'}</Link>
                </h2>
                <Button variant="quiet" loading={removing === r.id} onClick={() => remove(r)} aria-label={`Supprimer le bilan du ${formatDate(r.createdAt)}`}>
                  Supprimer
                </Button>
              </div>
              <p className="muted">
                <span>{formatDate(r.createdAt)}</span> · <span>{PRACTICE_TYPE[r.type].label}</span> · <span>{PRACTICE_DIFFICULTY[r.difficulty].label}</span>
              </p>
              <p className="hbars__track">
                <span className="practice-meter" aria-hidden="true">
                  <span className="hbars__bar" style={{ width: `${r.score}%` }} />
                </span>
                <span className="hbars__value">{r.score}/100</span>
              </p>
              {r.mainPriority && (
                <p>
                  <span className="muted">À corriger d’abord :</span> <span>{PRACTICE_CRITERION[r.mainPriority].label}</span>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** FE-INT-08 : un bilan gardé. */
export function PracticeReportPage() {
  useDocumentTitle('Bilan de simulation');
  const { reportId = '' } = useParams();
  const report = useAsync(() => coachingApi.savedReport(reportId), [reportId]);
  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/practice">Mes entraînements</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Bilan</span>
      </nav>
      <header className="page-head">
        <h1 className="page-head__title">{report.data?.jobTitle ?? 'Bilan de simulation'}</h1>
      </header>
      {report.error ? (
        <ErrorState error={report.error} onRetry={report.reload} />
      ) : !report.data ? (
        <PageSkeleton />
      ) : (
        <PracticeReportView
          report={report.data}
          actions={<ButtonLink to={practicePath(report.data.jobId, report.data.external)}>Refaire une simulation</ButtonLink>}
        />
      )}
    </div>
  );
}
