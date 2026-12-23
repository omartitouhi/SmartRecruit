import { AVAILABILITY, formatDay, formatDayShort, formatSalary, formatYearMonth } from '../../lib/format';
import { languageLabel, skillLabel } from '../../lib/skills';
import type { CandidatePreferences, CandidateProfile } from '../../types';
import { Tag } from '../ui/Tag';

/** « À l'écoute · dès le 4 janv. 2027 · préavis 8 sem. » */
function availabilityText(p: CandidatePreferences) {
  return [
    p.availability ? AVAILABILITY[p.availability].label : null,
    p.availableFrom ? `dès le ${formatDayShort(p.availableFrom)}` : null,
    p.noticePeriodWeeks !== null ? `préavis ${p.noticePeriodWeeks} sem.` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Coordonnées et recherche du candidat vues par un recruteur ; sert aussi à l'aperçu du candidat (FE-USER-15). */
export function CandidateFacts({ candidate }: { candidate: CandidateProfile }) {
  const { phone, location, preferences } = candidate;
  const salary = formatSalary(preferences?.expectedSalary, preferences?.expectedSalary);
  const rows: [string, string | null | undefined][] = [
    ['Téléphone', phone],
    ['Ville', location],
    ['Disponibilité', preferences?.availability && availabilityText(preferences)],
    ['Recherche', preferences?.targetTitles.join(', ')],
    ['Salaire attendu', salary],
  ];
  return (
    <dl className="props detail__props">
      <dt>Email</dt>
      <dd>
        <a className="text-link" href={`mailto:${candidate.email}`}>
          {candidate.email}
        </a>
      </dd>
      {rows.map(
        ([label, value]) =>
          value && (
            <div className="props__row" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** Parcours, compétences et langues ; chaque partie disparaît si elle est vide. */
export function CandidateCareer({ candidate }: { candidate: CandidateProfile }) {
  const { experiences, education, skills, languages } = candidate;
  return (
    <>
      {experiences.length + education.length > 0 && (
        <>
          <h3 className="detail-sub">Parcours</h3>
          <ul className="career">
            {experiences.map((x, i) => (
              <li key={i}>
                <span className="cell-strong">{x.title}</span> · {x.company}
                <span className="muted">
                  {' '}
                  · {formatYearMonth(x.startDate)} – {formatYearMonth(x.endDate)}
                </span>
              </li>
            ))}
            {education.map((x, i) => (
              <li key={`e${i}`}>
                <span className="cell-strong">{x.degree}</span> · {x.institution}
                <span className="muted"> · {x.year}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {skills.length > 0 && (
        <div className="tag-list" style={{ marginTop: 12 }}>
          {skills.map((s) => (
            <Tag key={s.name} tone={s.level === 'EXPERT' || s.level === 'ADVANCED' ? 'blue' : undefined}>
              {skillLabel(s)}
            </Tag>
          ))}
        </div>
      )}
      {languages.length > 0 && (
        <p className="muted" style={{ marginTop: 8 }}>
          Langues : {languages.map(languageLabel).join(', ')}
        </p>
      )}
    </>
  );
}

/** Certifications (BE-USER-12), soft skills et centres d'intérêt (BE-USER-14) ; rien si le candidat n'en a pas. */
export function CandidateExtras({ candidate }: { candidate: CandidateProfile }) {
  const { certifications = [], softSkills = [], interests = [] } = candidate;
  return (
    <>
      {certifications.length > 0 && (
        <>
          <h3 className="detail-sub">Certifications</h3>
          <ul className="career">
            {certifications.map((c, i) => (
              <li key={i}>
                <span className="cell-strong">{c.name}</span> · {c.issuer}
                <span className="muted">
                  {' '}
                  · {formatDay(c.issuedAt)}
                  {c.expiresAt && !c.expired && `, valable jusqu’au ${formatDay(c.expiresAt)}`}
                </span>{' '}
                {c.expired && <Tag tone="yellow">Expirée</Tag>}{' '}
                {c.credentialUrl && (
                  <a className="text-link" href={c.credentialUrl} target="_blank" rel="noopener noreferrer" aria-label={`Vérifier ${c.name} (nouvel onglet)`}>
                    Vérifier
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {softSkills.length > 0 && (
        <>
          <h3 className="detail-sub">Soft skills</h3>
          <div className="tag-list">
            {softSkills.map((s) => (
              <Tag key={s}>{s}</Tag>
            ))}
          </div>
        </>
      )}
      {interests.length > 0 && (
        <p className="muted" style={{ marginTop: 8 }}>
          Centres d’intérêt : {interests.join(', ')}
        </p>
      )}
    </>
  );
}
