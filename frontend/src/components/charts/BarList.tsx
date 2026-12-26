import type { ReactNode } from 'react';
import { formatInt } from '../../lib/format';

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** Remplace le nombre entier, par exemple « 2,5 jours ». */
  display?: string;
  /** Barre mise en avant ; `note` dit pourquoi, car la couleur ne suffit pas. */
  highlighted?: boolean;
  note?: ReactNode;
}

/** Barres classées : le nom et la valeur au-dessus de la barre, sur une piste claire. */
export function BarList({ items, columns = false }: { items: BarItem[]; columns?: boolean }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className={`barlist${columns ? ' barlist--columns' : ''}`}>
      {items.map((item) => (
        <li key={item.key} className="barlist__row">
          <span className="barlist__label">{item.label}</span>
          {item.note}
          <span className="barlist__value">{item.display ?? formatInt(item.value)}</span>
          <span className="barlist__track" aria-hidden="true">
            {item.value > 0 && (
              <span className={`barlist__bar${item.highlighted ? ' barlist__bar--highlighted' : ''}`} style={{ width: `${(item.value / max) * 100}%` }} />
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
