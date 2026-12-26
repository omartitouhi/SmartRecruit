import type { TrackedSummary } from '../../api/tracker';
import { formatDayShort, formatInt, pluralize } from '../../lib/format';
import { searchStats, WEEKS } from '../../lib/trackerStats';
import { ColumnChart } from '../charts/ColumnChart';
import { StatTile } from '../charts/StatTile';
import { EmptyState } from '../ui/States';

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)} %`;

/** FE-TRACK-08 : résultats de la recherche, calculés à partir des statuts que le candidat a choisis. */
export function TrackerStats({ items }: { items: TrackedSummary[] }) {
  const stats = searchStats(items);
  if (!stats.sent) {
    return <EmptyState title="Pas encore de statistiques">Passez une offre à « Postulé » : vos résultats s’afficheront ici.</EmptyState>;
  }
  return (
    <div className="stack tracker-stats">
      <div className="tiles tiles--five">
        <StatTile icon="send" label="Candidatures envoyées" value={formatInt(stats.sent)} />
        <StatTile icon="reply" label="Taux de réponse" value={percent(stats.replied, stats.sent)} detail={`${formatInt(stats.replied)} sur ${formatInt(stats.sent)}`} />
        <StatTile icon="calendar" label="Entretiens obtenus" value={formatInt(stats.interviews)} detail={`${percent(stats.interviews, stats.sent)} des envois`} />
        <StatTile icon="gift" label="Offres reçues" value={formatInt(stats.offers)} />
        <StatTile icon="clock" label="Délai moyen de réponse" value={stats.replyDays === null ? '—' : pluralize(stats.replyDays, 'jour')} />
      </div>
      <div className="dash-charts dash-charts--even">
        <section className="panel chart" aria-labelledby="stats-weeks">
          <h2 className="panel__title" id="stats-weeks">
            {`Candidatures des ${WEEKS} dernières semaines`}
          </h2>
          <p className="panel__sub">Envois par semaine, selon le lundi</p>
          <ColumnChart columns={stats.weeks.map((w) => ({ key: w.monday, label: formatDayShort(w.monday), name: `Semaine du ${formatDayShort(w.monday)}`, value: w.sent }))} />
        </section>
        <section className="panel" aria-labelledby="stats-sources">
          <h2 className="panel__title" id="stats-sources">
            Résultats par site
          </h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col">Envoyées</th>
                  <th scope="col">Réponses</th>
                  <th scope="col">Entretiens</th>
                </tr>
              </thead>
              <tbody>
                {stats.sources.map((s) => (
                  <tr key={s.name}>
                    <th scope="row">{s.name || 'Site non précisé'}</th>
                    <td>{formatInt(s.sent)}</td>
                    <td>
                      {formatInt(s.replied)} <span className="muted">({percent(s.replied, s.sent)})</span>
                    </td>
                    <td>{formatInt(s.interviews)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <p className="muted">Le délai compte jusqu’au jour où vous avez changé le statut. Un refus compte comme une réponse.</p>
    </div>
  );
}
