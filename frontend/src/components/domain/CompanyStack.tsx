import { Link } from 'react-router-dom';
import { candidatesApi } from '../../api/candidates';
import { pluralize } from '../../lib/format';
import { nameKey } from '../../lib/skills';
import { useAsync } from '../../lib/useAsync';
import { Tag } from '../ui/Tag';

/** FE-COMP-16 — technologies de l'entreprise ; celles du profil du candidat connecté sont mises en avant. */
export function CompanyStack({ technologies, compare }: { technologies: string[]; compare: boolean }) {
  // Without a readable profile the list stays plain.
  const profile = useAsync(() => (compare ? candidatesApi.getMyProfile().catch(() => null) : Promise.resolve(null)), [compare]);
  if (!technologies.length) return null;
  const mine = new Set((profile.data?.skills ?? []).map((s) => nameKey(s.name)));
  const shared = technologies.filter((t) => mine.has(nameKey(t)));
  return (
    <section className="detail-section" aria-labelledby="stack-title">
      <h2 className="section-title" id="stack-title">
        Notre stack
      </h2>
      <ul className="tag-list benefits" aria-label="Technologies">
        {technologies.map((t) => (
          <li key={t}>
            {mine.has(nameKey(t)) ? (
              <Tag tone="green">
                <span aria-hidden="true">✓ </span>
                {t}
                <span className="visually-hidden"> (dans votre profil)</span>
              </Tag>
            ) : (
              <Tag>{t}</Tag>
            )}
          </li>
        ))}
      </ul>
      {profile.data && (
        <p className="muted detail-section__note">
          {shared.length ? (
            `${pluralize(shared.length, 'technologie')} de votre profil sur ${technologies.length}.`
          ) : (
            <>
              Aucune ne figure dans <Link className="text-link" to="/candidate/profile">votre profil</Link> pour l’instant.
            </>
          )}
        </p>
      )}
    </section>
  );
}
