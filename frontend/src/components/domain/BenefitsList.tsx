import { Tag } from '../ui/Tag';

/** Avantages d'une entreprise ou d'une offre ; le titre visible est à la charge de la page. */
export function BenefitsList({ items }: { items: string[] }) {
  return (
    <ul className="tag-list benefits" aria-label="Avantages">
      {items.map((b) => (
        <li key={b}>
          <Tag tone="green">{b}</Tag>
        </li>
      ))}
    </ul>
  );
}
