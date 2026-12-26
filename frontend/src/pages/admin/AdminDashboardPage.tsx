import { useState } from 'react';
import { dashboardApi } from '../../api/dashboard';
import { BarList } from '../../components/charts/BarList';
import { StatTile } from '../../components/charts/StatTile';
import { StatTilesSkeleton } from '../../components/charts/StatTilesSkeleton';
import { PeriodFilter } from '../../components/domain/PeriodFilter';
import { StatusBreakdown } from '../../components/domain/StatusBreakdown';
import { TrendsPanel } from '../../components/domain/TrendsPanel';
import { ButtonLink } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/States';
import { formatDays, formatInt, formatScore, ROLE_LABEL } from '../../lib/format';
import { periodOf } from '../../lib/period';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import type { GlobalStats, Role } from '../../types';

const ROLES: Role[] = ['CANDIDATE', 'RECRUITER', 'ADMIN'];

export function AdminDashboardPage() {
  useDocumentTitle('Tableau de bord');
  const [days, setDays] = useState('');
  const stats = useAsync(() => dashboardApi.globalStats(periodOf(days)), [days]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Tableau de bord</h1>
          <p className="page-head__text">Activité de la plateforme et outils d’administration.</p>
        </div>
        <div className="detail-actions">
          <ButtonLink to="/admin/users" variant="ghost">
            Utilisateurs
          </ButtonLink>
          <ButtonLink to="/admin/jobs" variant="ghost">
            Modération des offres
          </ButtonLink>
          <ButtonLink to="/admin/audit-log" variant="ghost">
            Journal d’audit
          </ButtonLink>
        </div>
      </header>

      <div className="period-filter">
        <PeriodFilter value={days} onChange={setDays} />
      </div>

      {stats.error ? (
        <ErrorState error={stats.error} onRetry={stats.reload} />
      ) : stats.loading || !stats.data ? (
        <div className="tiles">
          <StatTilesSkeleton />
        </div>
      ) : (
        <Overview stats={stats.data} />
      )}
      <TrendsPanel days={days} />
    </div>
  );
}

function Overview({ stats }: { stats: GlobalStats }) {
  return (
    <>
      <div className="tiles">
        <StatTile icon="briefcase" label="Offres publiées" value={formatInt(stats.activeJobs)} />
        <StatTile icon="inbox" label="Candidatures" value={formatInt(stats.totalApplications)} />
        <StatTile icon="users" label="Utilisateurs" value={formatInt(stats.totalUsers)} />
        {stats.averageMatchScore === null ? (
          <StatTile icon="gauge" label="Score moyen des candidatures" value="—" />
        ) : (
          <StatTile icon="gauge" label="Score moyen des candidatures" value={formatScore(stats.averageMatchScore)} unit="/ 100" />
        )}
      </div>
      {/* EXT-DASH-01: null when the source service is down. */}
      <div className="tiles tiles--two tiles--next">
        <StatTile compact icon="clock" label="Délai moyen de décision" value={stats.averageDecisionDays == null ? '—' : formatDays(stats.averageDecisionDays)} />
        <StatTile
          compact
          icon="hourglass"
          label="Offres clôturées sous 7 jours"
          value={stats.jobsClosingSoon == null ? '—' : formatInt(stats.jobsClosingSoon)}
          attention={Boolean(stats.jobsClosingSoon)}
        />
      </div>
      <div className="dash-charts dash-charts--even">
        {stats.applicationsByStatus && <StatusBreakdown byStatus={stats.applicationsByStatus} />}
        <section className="panel chart" aria-labelledby="roles-title">
          <h2 className="panel__title" id="roles-title">
            Utilisateurs par rôle
          </h2>
          <p className="panel__sub">Comptes actifs ou désactivés, hors supprimés.</p>
          <BarList items={ROLES.map((role) => ({ key: role, label: ROLE_LABEL[role], value: stats.usersByRole[role] ?? 0 }))} />
        </section>
      </div>
    </>
  );
}
