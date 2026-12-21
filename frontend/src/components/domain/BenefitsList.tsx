import { Tag } from '../ui/Tag';

/** Avantages d'une entreprise ou d'une offre ; rien quand la liste est vide. */
export function BenefitsList({ items, title }: { items: string[]; title: string }) {
  if (!items.length) return null;
  return (
    <div className="benefits">
      <h3 className="job-description__sub">{title}</h3>
      <ul className="tag-list" aria-label={title}>
        {items.map((b) => (
          <li key={b}>
            <Tag tone="green">{b}</Tag>
          </li>
        ))}
      </ul>
    </div>
  );
}
