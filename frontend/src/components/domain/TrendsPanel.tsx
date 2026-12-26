import { dashboardApi } from '../../api/dashboard';
import { APPLICATION_STATUS, formatDays, formatDayShort, formatInt, formatRate, formatScore, formatYearMonth, LOCALE_MONTH, pluralize } from '../../lib/format';
import { periodOf } from '../../lib/period';
import { useAsync } from '../../lib/useAsync';
import type { ApplicationSource, ApplicationTrends } from '../../types';
import { BarList } from '../charts/BarList';
import { ColumnChart } from '../charts/ColumnChart';
import { EmptyState, ErrorState, SkeletonRows } from '../ui/States';

const SOURCE_LABEL: Record<ApplicationSource, string> = {
  PLATFORM: 'Recherche sur SmartRecruit',
  CAREER_SITE: 'Site carrières',
  WIDGET: 'Site de l’entreprise',
  JOB_FEED: 'Sites d’emploi partenaires',
  JOB_ALERT: 'Alerte emploi',
  INVITATION: 'Invitation d’un recruteur',
  SHARED_LINK: 'Lien partagé',
  REFERRAL: 'Cooptation',
};

const TITLE = { DAY: 'Candidatures par jour', WEEK: 'Candidatures par semaine', MONTH: 'Candidatures par mois' };

const columnOf = ({ start, received }: ApplicationTrends['points'][number], unit: ApplicationTrends['unit']) => {
  const day = formatDayShort(start);
  if (unit === 'MONTH') return { key: start, label: LOCALE_MONTH.format(new Date(`${start}T12:00:00Z`)), name: formatYearMonth(start.slice(0, 7)), value: received };
  return { key: start, label: day, name: unit === 'WEEK' ? `Semaine du ${day}` : day, value: received };
};

/** « +12 % » ; sans candidature avant, aucune comparaison n'a de sens. */
function change({ received, previousReceived }: ApplicationTrends) {
  if (!previousReceived) return null;
  const percent = Math.round((100 * (received - previousReceived)) / previousReceived);
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${formatInt(Math.abs(percent))} %`;
}

/** FE-DASH-05 : évolution des candidatures, temps passé à chaque étape et résultats par origine. */
export function TrendsPanel({ companyId, days }: {
  /** Absent : toute la plateforme (ADMIN). */
  companyId?: string;
  /** Valeur du filtre de période ; vide : les 12 derniers mois. */
  days: string;
}) {
  const trends = useAsync(() => dashboardApi.trends(companyId, periodOf(days)), [companyId, days]);
  if (trends.error) return <ErrorState error={trends.error} onRetry={trends.reload} />;
  if (!trends.data) {
    return (
      <div className="panel trends">
        <SkeletonRows rows={4} />
      </div>
    );
  }
  const data = trends.data;
  const evolution = change(data);
  const timed = data.steps.filter((s) => s.averageDays !== null);
  return (
    <div className="trends" aria-busy={trends.loading}>
      <section className="panel chart" aria-labelledby="trends-title">
        <h2 className="panel__title" id="trends-title">
          {TITLE[data.unit]}
        </h2>
        <p className="panel__sub">
          {`${pluralize(data.received, 'candidature')}, du ${formatDayShort(data.from)} au ${formatDayShort(data.to)}`}
          {evolution && ` · ${evolution} par rapport à la période précédente`}
        </p>
        <ColumnChart columns={data.points.map((p) => columnOf(p, data.unit))} />
      </section>
      <div className="dash-charts dash-charts--even">
        <section className="panel chart" aria-labelledby="steps-title">
          <h2 className="panel__title" id="steps-title">
            Temps passé à chaque étape
          </h2>
          <p className="panel__sub">Moyenne des candidatures qui ont quitté l’étape.</p>
          {timed.length ? (
            <BarList items={timed.map((s) => ({ key: s.status, label: APPLICATION_STATUS[s.status].label, value: s.averageDays ?? 0, display: formatDays(s.averageDays ?? 0) }))} />
          ) : (
            <EmptyState title="Pas encore de durée">Elle apparaîtra dès qu’une candidature changera d’étape.</EmptyState>
          )}
        </section>
        <section className="panel" aria-labelledby="sources-title">
          <h2 className="panel__title" id="sources-title">
            Origine des candidatures
          </h2>
          <p className="panel__sub">Ce que chaque canal apporte, jusqu’à l’embauche.</p>
          {data.sources.length ? (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Origine</th>
                    <th scope="col">Reçues</th>
                    <th scope="col">Entretiens</th>
                    <th scope="col">Embauches</th>
                    <th scope="col">Score moyen</th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((s) => (
                    <tr key={s.source ?? 'unknown'}>
                      <th scope="row">{s.source ? SOURCE_LABEL[s.source] : 'Origine non enregistrée'}</th>
                      <td>{formatInt(s.received)}</td>
                      <td>
                        {formatInt(s.interviews)} <span className="muted">({formatRate(s.interviews / s.received)})</span>
                      </td>
                      <td>{formatInt(s.hired)}</td>
                      <td>{s.averageScore === null ? '—' : formatScore(s.averageScore)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="Aucune candidature sur cette période">Choisissez une période plus longue.</EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}
