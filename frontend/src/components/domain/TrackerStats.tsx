import type { TrackedSummary } from '../../api/tracker';
import { formatDayShort, formatInt, pluralize } from '../../lib/format';
import { searchStats, WEEKS } from '../../lib/trackerStats';
import { EmptyState } from '../ui/States';

const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)} %`;

/** FE-TRACK-08 : résultats de la recherche, calculés à partir des statuts que le candidat a choisis. */
export function TrackerStats({ items }: { items: TrackedSummary[] }) {
  const stats = searchStats(items);
  if (!stats.sent) {
    return <EmptyState title="Pas encore de statistiques">Passez une offre à « Postulé » : vos résultats s’afficheront ici.</EmptyState>;
  }
  const busiest = Math.max(1, ...stats.weeks.map((w) => w.sent));
  const figures = [
    { label: 'Candidatures envoyées', value: formatInt(stats.sent), detail: null },
    { label: 'Taux de réponse', value: percent(stats.replied, stats.sent), detail: `${formatInt(stats.replied)} sur ${formatInt(stats.sent)}` },
    { label: 'Entretiens obtenus', value: formatInt(stats.interviews), detail: percent(stats.interviews, stats.sent) },
    { label: 'Offres reçues', value: formatInt(stats.offers), detail: null },
    { label: 'Délai moyen de réponse', value: stats.replyDays === null ? '—' : pluralize(stats.replyDays, 'jour'), detail: null },
  ];
  return (
    <div className="stack tracker-stats">
      <dl className="panel tracker-figures">
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>
              {f.value} {f.detail && <small className="muted">({f.detail})</small>}
            </dd>
          </div>
        ))}
      </dl>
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
      <section className="panel chart" aria-labelledby="stats-weeks">
        <h2 className="panel__title" id="stats-weeks">
          {`Candidatures des ${WEEKS} dernières semaines`}
        </h2>
        <ul className="hbars">
          {stats.weeks.map((w) => (
            <li key={w.monday} className="hbars__row">
              <span className="hbars__label">{`Semaine du ${formatDayShort(w.monday)}`}</span>
              <span className="hbars__track">
                {w.sent > 0 && <span className="hbars__bar hbars__bar--blue" style={{ width: `${(w.sent / busiest) * 85}%` }} />}
                <span className="hbars__value">{formatInt(w.sent)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <p className="muted">Le délai compte jusqu’au jour où vous avez changé le statut. Un refus compte comme une réponse.</p>
    </div>
  );
}
