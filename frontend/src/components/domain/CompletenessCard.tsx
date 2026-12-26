import { Link } from 'react-router-dom';
import { fullName } from '../../api/candidates';
import { profileCompleteness } from '../../lib/completeness';
import { scoreBand } from '../../lib/format';
import type { CandidateProfile } from '../../types';
import { Gauge } from '../charts/Gauge';
import { CandidateAvatar } from './CandidateAvatar';

/** FE-USER-14 — complétude du profil et les trois actions qui rapportent le plus. */
export function CompletenessCard({ profile, identity = false }: {
  profile: CandidateProfile;
  /** En-tête de « Mon profil » : photo, nom et titre à gauche, pourcentage en badge. */
  identity?: boolean;
}) {
  const { percent, actions } = profileCompleteness(profile);
  const next = actions.length > 0 && (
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
  );
  if (!identity) {
    return (
      <section className="panel completeness completeness--gauge" aria-labelledby="completeness-title">
        <Gauge percent={percent} labelledBy="completeness-title" />
        <div>
          <h2 className="panel__title" id="completeness-title">
            Profil complet à {percent} %
          </h2>
          <p className="panel__sub">{actions.length ? 'Ce qui le ferait progresser le plus :' : 'Rien à ajouter, bravo !'}</p>
          {next}
        </div>
      </section>
    );
  }
  return (
    <section className="panel completeness" aria-labelledby="completeness-title">
      <div className="panel__head" style={{ marginBottom: 0 }}>
        <div className="candidate-cell">
          <CandidateAvatar candidate={profile} size="lg" />
          <div>
            <p className="panel__title">{fullName(profile)}</p>
            {profile.headline && <p className="panel__sub">{profile.headline}</p>}
          </div>
        </div>
        <h2 className={`tag tag--${scoreBand(percent).tone} num`} id="completeness-title">
          Profil complet à {percent} %
        </h2>
      </div>
      <div className="meter" role="meter" aria-labelledby="completeness-title" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="meter__fill" style={{ width: `${percent}%` }} />
      </div>
      {next}
    </section>
  );
}
