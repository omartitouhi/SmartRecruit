import { Link } from 'react-router-dom';
import { profileCompleteness } from '../../lib/completeness';
import type { CandidateProfile } from '../../types';

/** FE-USER-14 — complétude du profil et les trois actions qui rapportent le plus. */
export function CompletenessCard({ profile }: { profile: CandidateProfile }) {
  const { percent, actions } = profileCompleteness(profile);
  return (
    <section className="panel completeness" aria-labelledby="completeness-title">
      <div className="panel__head" style={{ marginBottom: 0 }}>
        <h2 className="panel__title" id="completeness-title">
          Profil complet à {percent} %
        </h2>
        {actions.length === 0 && <span className="muted">Rien à ajouter, bravo !</span>}
      </div>
      <div className="meter" role="meter" aria-labelledby="completeness-title" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="meter__fill" style={{ width: `${percent}%` }} />
      </div>
      {actions.length > 0 && (
        <ul className="completeness__actions">
          {actions.slice(0, 3).map((a) => (
            <li key={a.id}>
              <Link className="text-link" to={a.to}>
                {a.label}
              </Link>
              <span className="muted num"> +{a.points} %</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
