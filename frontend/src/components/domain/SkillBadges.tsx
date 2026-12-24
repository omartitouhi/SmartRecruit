import { badgesApi } from '../../api/jobExtras';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Tag } from '../ui/Tag';

/** FE-USER-07 : compétences prouvées par un test. Sans `candidateId`, ce sont celles du candidat connecté. */
export function SkillBadges({ candidateId }: { candidateId?: string }) {
  const badges = useAsync(() => badgesApi.list(candidateId).catch(() => []), [candidateId]).data;
  if (!badges?.length) return null;
  return (
    <div className="stack" style={{ marginTop: 8 }}>
      <span className="field__label">Compétences vérifiées</span>
      <ul className="tag-list">
        {badges.map((b) => (
          <li key={b.id} title={`Test réussi le ${formatDate(b.awardedAt)}`}>
            <Tag tone={b.expired ? 'grey' : 'green'}>
              <span aria-hidden="true">✓</span> {b.skill} · {b.score} %{b.expired && ' (expiré)'}
              <span className="visually-hidden">, test réussi le {formatDate(b.awardedAt)}</span>
            </Tag>
          </li>
        ))}
      </ul>
    </div>
  );
}
