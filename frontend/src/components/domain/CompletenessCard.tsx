import { Link } from 'react-router-dom';
import { fullName } from '../../api/candidates';
import { profileCompleteness } from '../../lib/completeness';
import { scoreBand } from '../../lib/format';
import type { CandidateProfile } from '../../types';
import { CandidateAvatar } from './CandidateAvatar';

/** FE-USER-14 — complétude du profil et les trois actions qui rapportent le plus. */
export function CompletenessCard({ profile, identity = false }: {
  profile: CandidateProfile;
  /** En-tête de « Mon profil » : photo, nom et titre à gauche, pourcentage en badge. */
  identity?: boolean;
}) {
  const { percent, actions } = profileCompleteness(profile);
  return (
    <section className="panel completeness" aria-labelledby="completeness-title">
      <div className="panel__head" style={{ marginBottom: 0 }}>
        {identity && (
          <div className="candidate-cell">
            <CandidateAvatar candidate={profile} size="lg" />
            <div>
              <p className="panel__title">{fullName(profile)}</p>
              {profile.headline && <p className="panel__sub">{profile.headline}</p>}
            </div>
          </div>
        )}
        <h2 className={identity ? `tag tag--${scoreBand(percent).tone} num` : 'panel__title'} id="completeness-title">
          Profil complet à {percent} %
        </h2>
        {!identity && actions.length === 0 && <span className="muted">Rien à ajouter, bravo !</span>}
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
