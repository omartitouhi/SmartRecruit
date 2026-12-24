import type { ReactNode } from 'react';
import { formatScore, formatYearMonth } from '../../lib/format';
import { skillLabel } from '../../lib/skills';
import { rowName, type RankingRow } from '../../pages/recruiter/rankingCsv';
import type { CandidateProfile } from '../../types';
import { Button } from '../ui/Button';
import { ScoreChip } from '../ui/ScoreBreakdown';
import { Tag } from '../ui/Tag';

const profileOf = (row: RankingRow): CandidateProfile | null => (row.candidate && !row.candidate.deleted ? row.candidate : null);

/** FE-APP-09 — 2 ou 3 candidats d'une même offre côte à côte : score par critère, compétences, postes, diplômes (« Expérience » et « Formation » sont déjà des critères). */
export function CandidateComparison({ rows, onClose }: { rows: RankingRow[]; onClose: () => void }) {
  const criteria = [...new Set(rows.flatMap((r) => r.application.matchScore?.criteria.map((c) => c.label) ?? []))];
  const line = (label: string, cell: (row: RankingRow) => ReactNode) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      {rows.map((row) => (
        <td key={row.application.id}>{cell(row) || <span className="muted">Non renseigné</span>}</td>
      ))}
    </tr>
  );
  return (
    <section className="panel" aria-label="Comparaison des candidats">
      <div className="panel__head">
        <h2 className="panel__title">Comparaison</h2>
        <Button variant="ghost" onClick={onClose}>
          Fermer la comparaison
        </Button>
      </div>
      <div className="table-wrap">
        <table className="table comparison">
          <thead>
            <tr>
              <th scope="col">Critère</th>
              {rows.map((row) => (
                <th scope="col" key={row.application.id}>
                  {rowName(row)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {line('Score global', (r) => <ScoreChip score={r.application.matchScore?.score} />)}
            {criteria.map((label) =>
              line(label, (r) => {
                const criterion = r.application.matchScore?.criteria.find((c) => c.label === label);
                if (!criterion) return null;
                return (
                  <>
                    <span className="cell-strong">
                      {criterion.weight > 0 ? `${formatScore(criterion.contribution)} / ${formatScore(criterion.weight * 100)}` : 'Non évalué'}
                    </span>
                    <div className="muted">{criterion.explanation}</div>
                  </>
                );
              }),
            )}
            {line('Compétences', (r) => {
              const skills = profileOf(r)?.skills ?? [];
              return skills.length > 0 && <div className="tag-list">{skills.map((s) => <Tag key={s.name}>{skillLabel(s)}</Tag>)}</div>;
            })}
            {line('Postes occupés', (r) => {
              const experiences = profileOf(r)?.experiences ?? [];
              return (
                experiences.length > 0 && (
                  <ul className="career">
                    {experiences.map((x, i) => (
                      <li key={i}>
                        <span className="cell-strong">{x.title}</span> · {x.company}
                        <div className="muted">
                          {formatYearMonth(x.startDate)} – {formatYearMonth(x.endDate)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              );
            })}
            {line('Diplômes', (r) => {
              const education = profileOf(r)?.education ?? [];
              if (r.application.anonymous) return <span className="muted">Masqués (recrutement anonyme)</span>;
              return (
                education.length > 0 && (
                  <ul className="career">
                    {education.map((x, i) => (
                      <li key={i}>
                        <span className="cell-strong">{x.degree}</span> · {x.institution} <span className="muted">({x.year})</span>
                      </li>
                    ))}
                  </ul>
                )
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
