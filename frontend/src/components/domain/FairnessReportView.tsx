import { DIMENSION_LABEL, engineLabel, gapText, groupLabel, MEASURE_LABEL, measureValue } from '../../lib/fairness';
import { formatDate, formatDays, formatInt, formatScore, pluralize } from '../../lib/format';
import type { FairnessDimension, FairnessMeasure, FairnessReport } from '../../types';
import { EmptyState } from '../ui/States';
import { Tag } from '../ui/Tag';

const NOTE: Record<FairnessDimension['key'], string> = {
  EDUCATION: 'Le score tient compte du niveau d’études : un écart de score est en partie attendu.',
  LOCATION: 'Le score ne tient jamais compte du lieu : un écart mérite une explication.',
  EXPERIENCE: 'Le score tient compte de l’expérience : un écart de score est en partie attendu.',
};

/** FE-FAIR-02 — scores et décisions comparés par groupe, avec les écarts importants, puis les moteurs de calcul. */
export function FairnessReportView({ report }: { report: FairnessReport }) {
  if (!report.applications) {
    return <EmptyState title="Aucune candidature à analyser">Changez de période ou d’offre pour voir la comparaison.</EmptyState>;
  }
  const gaps = report.dimensions.flatMap((d) => d.gaps);
  const alerts = gaps.filter((g) => g.level === 'ALERT').length;
  const { pending, answered, changed, averageAnswerDays } = report.humanReviews;
  const tiles = [
    { label: 'Candidatures analysées', value: formatInt(report.applications), detail: `${formatInt(report.scored)} avec un score` },
    { label: 'Score moyen', value: report.averageScore === null ? '—' : formatScore(report.averageScore), detail: 'sur 100' },
    { label: 'Écarts en alerte', value: formatInt(alerts), detail: `${formatInt(gaps.length - alerts)} à surveiller` },
    {
      label: 'Revues humaines',
      value: formatInt(pending + answered),
      detail: `${formatInt(pending)} en attente`,
    },
  ];
  return (
    <>
      <div className="tiles">
        {tiles.map((t) => (
          <div className="panel tile" key={t.label}>
            <p className="tile__label">{t.label}</p>
            <p className="tile__value">{t.value}</p>
            <p className="fairness__tile-detail muted">{t.detail}</p>
          </div>
        ))}
      </div>

      {report.dimensions.map((d) => (
        <DimensionPanel key={d.key} dimension={d} minGroupSize={report.minGroupSize} />
      ))}

      <section className="panel" aria-labelledby="engines-title">
        <h2 className="panel__title" id="engines-title">
          Moteurs de calcul
        </h2>
        <p className="panel__sub">Chaque score garde le nom du moteur qui l’a produit, et sa date.</p>
        {report.engines.length === 0 ? (
          <p className="muted">Aucun score calculé.</p>
        ) : (
          <div className="table-wrap" role="group" aria-labelledby="engines-title" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Moteur</th>
                  <th>Scores</th>
                  <th>Score moyen</th>
                  <th>Premier calcul</th>
                  <th>Dernier calcul</th>
                </tr>
              </thead>
              <tbody>
                {report.engines.map((e) => (
                  <tr key={`${e.engine}-${e.model}`}>
                    <td>
                      <span className="cell-strong">{engineLabel(e.engine)}</span>
                      {e.model && <span className="muted"> {e.model}</span>}
                    </td>
                    <td className="num">{formatInt(e.scores)}</td>
                    <td className="num">{formatScore(e.averageScore)}</td>
                    <td className="muted">{formatDate(e.firstAt)}</td>
                    <td className="muted">{formatDate(e.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {answered > 0 && (
        <p className="muted">
          {`${pluralize(answered, 'revue humaine traitée', 'revues humaines traitées')}, dont ${formatInt(changed)} avec un changement.`}
          {averageAnswerDays !== null && ` Délai moyen de réponse : ${formatDays(averageAnswerDays)}.`}
        </p>
      )}

      <details className="panel">
        <summary className="panel__title">Comment lire ces chiffres</summary>
        <ul className="fairness__method">
          <li>Un écart est signalé quand un taux est inférieur à 80 % de celui du meilleur groupe, ou quand un score moyen a au moins 10 points de moins.</li>
          <li>« Alerte » : les deux groupes ont au moins 20 candidats et le hasard explique difficilement l’écart. « À surveiller » : trop peu de candidats pour conclure.</li>
          <li>Un écart n’est pas une preuve de discrimination : c’est une question à se poser sur l’offre, le score ou les décisions.</li>
          <li>Le passage en entretien se mesure sur toutes les candidatures non retirées, l’acceptation sur celles déjà décidées.</li>
          <li>Le genre et l’origine ne sont pas collectés : ils n’apparaissent donc pas ici.</li>
        </ul>
      </details>
    </>
  );
}

function DimensionPanel({ dimension, minGroupSize }: { dimension: FairnessDimension; minGroupSize: number }) {
  const { key, groups, gaps, hiddenApplications, unknownApplications } = dimension;
  const behind = (measure: FairnessMeasure, group: string) => gaps.some((g) => g.measure === measure && g.group === group);
  const title = `fairness-${key}`;
  return (
    <section className="panel" aria-labelledby={title}>
      <h2 className="panel__title" id={title}>
        {DIMENSION_LABEL[key]}
      </h2>
      <p className="panel__sub">{NOTE[key]}</p>
      {gaps.length > 0 && (
        <ul className="fairness__gaps">
          {gaps.map((gap) => (
            <li key={`${gap.measure}-${gap.group}`}>
              <Tag tone={gap.level === 'ALERT' ? 'red' : 'yellow'}>{gap.level === 'ALERT' ? '⚠ Alerte' : 'À surveiller'}</Tag>
              <span>{gapText(dimension, gap)}</span>
            </li>
          ))}
        </ul>
      )}
      {groups.length === 0 ? (
        <p className="muted">{`Aucun groupe d’au moins ${minGroupSize} candidats à comparer.`}</p>
      ) : (
        <div className="table-wrap" role="group" aria-labelledby={title} tabIndex={0}>
          <table className="table fairness__table">
            <thead>
              <tr>
                <th>Groupe</th>
                <th>Candidatures</th>
                <th>{MEASURE_LABEL.SCORE}</th>
                <th>{MEASURE_LABEL.INTERVIEW}</th>
                <th>{MEASURE_LABEL.ACCEPTANCE}</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.key}>
                  <th scope="row" className="cell-strong">
                    {groupLabel(key, g.key)}
                  </th>
                  <td className="num">{formatInt(g.applications)}</td>
                  <Measure measure="SCORE" value={g.averageScore} behind={behind('SCORE', g.key)} />
                  <Measure measure="INTERVIEW" value={g.interviewRate} behind={behind('INTERVIEW', g.key)} />
                  <Measure measure="ACCEPTANCE" value={g.acceptanceRate} behind={behind('ACCEPTANCE', g.key)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hiddenApplications > 0 && (
        <p className="fairness__note muted">
          {`${pluralize(hiddenApplications, 'candidature')} dans des groupes de moins de ${minGroupSize} candidats, masqués pour ne désigner personne.`}
        </p>
      )}
      {unknownApplications > 0 && <p className="fairness__note muted">{`${pluralize(unknownApplications, 'candidature')} sans cette information.`}</p>}
    </section>
  );
}

/** Une barre sur 100 et sa valeur ; l'écart signalé est marqué par un signe, pas seulement par la liste au-dessus. */
function Measure({ measure, value, behind }: { measure: FairnessMeasure; value: number | null; behind: boolean }) {
  if (value === null) return <td className="muted">Trop peu de candidats</td>;
  return (
    <td>
      <span className="fairness__measure">
        <span className="fairness__track" aria-hidden="true">
          <span className="fairness__bar" style={{ width: `${value}%` }} />
        </span>
        <span className="fairness__value">
          {measureValue(measure, value)}
          {behind && (
            <span title="Écart signalé">
              <span aria-hidden="true"> ▼</span>
              <span className="visually-hidden">Écart signalé</span>
            </span>
          )}
        </span>
      </span>
    </td>
  );
}
