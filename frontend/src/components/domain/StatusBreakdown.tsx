import { APPLICATION_STATUS } from '../../lib/format';
import { FUNNEL_STATUSES, type ApplicationsByStatus } from '../../types';
import { DonutChart } from '../charts/DonutChart';

const COLOR: Record<(typeof FUNNEL_STATUSES)[number], string> = {
  RECEIVED: 'var(--viz-received)',
  IN_REVIEW: 'var(--viz-review)',
  INTERVIEW: 'var(--viz-interview)',
  ACCEPTED: 'var(--viz-accepted)',
  REJECTED: 'var(--viz-rejected)',
};

/** Répartition des candidatures par statut (EXT-DASH-01), de la réception à la décision, hors retirées. */
export function StatusBreakdown({ byStatus, title = 'Candidatures par statut', id = 'status-title' }: {
  byStatus: ApplicationsByStatus;
  title?: string;
  id?: string;
}) {
  const slices = FUNNEL_STATUSES.map((s) => ({ key: s, label: APPLICATION_STATUS[s].label, value: byStatus[s] ?? 0, color: COLOR[s] }));
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  return (
    <section className="panel chart" aria-labelledby={id}>
      <h2 className="panel__title" id={id}>
        {title}
      </h2>
      <p className="panel__sub">{total ? 'Actives ou décidées, hors retirées.' : 'Aucune candidature pour l’instant.'}</p>
      <DonutChart slices={slices} unit={total === 1 ? 'candidature' : 'candidatures'} />
    </section>
  );
}
