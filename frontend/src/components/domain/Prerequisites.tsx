import { Link } from 'react-router-dom';
import { candidatesApi } from '../../api/candidates';
import { PREREQUISITE_STATUS, prerequisites } from '../../lib/prerequisites';
import { useAsync } from '../../lib/useAsync';
import type { Job } from '../../types';
import { Tag } from '../ui/Tag';

/** FE-JOB-20 — langues et formation demandées, avec la situation du candidat pour chacune (`compare`). */
export function Prerequisites({ job, compare = true }: { job: Pick<Job, 'requiredLanguages' | 'minEducation'>; compare?: boolean }) {
  // Without a readable profile every prerequisite is « à confirmer ».
  const profile = useAsync(() => (compare ? candidatesApi.getMyProfile().catch(() => null) : Promise.resolve(null)), [compare]);
  if (profile.loading) return null;
  const rows = prerequisites(job, profile.data ?? null);
  return (
    <section className="detail-section" aria-labelledby="prerequisites-title">
      <h2 className="section-title" id="prerequisites-title">
        Prérequis
      </h2>
      <ul className="prerequisites">
        {rows.map((r) => {
          const status = PREREQUISITE_STATUS[r.status];
          return (
            <li key={r.key}>
              <span>
                <span className="cell-strong">{r.label}</span>
                {compare && <span className="muted"> · Vous : {r.own}</span>}
              </span>
              {compare && <Tag tone={status.tone}>{status.label}</Tag>}
            </li>
          );
        })}
      </ul>
      {compare && rows.some((r) => r.status === 'UNKNOWN') && (
        <p className="muted detail-section__note">
          <Link className="text-link" to="/candidate/profile">
            Complétez votre profil
          </Link>{' '}
          pour lever les points à confirmer.
        </p>
      )}
    </section>
  );
}
