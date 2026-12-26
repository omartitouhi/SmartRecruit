import { useState } from 'react';
import { formatInt, formatRate } from '../../lib/format';

export interface Slice {
  key: string;
  label: string;
  value: number;
  /** Couleur propre à cette catégorie, quel que soit son rang. */
  color: string;
}

/** En pourcentage du tour. */
const GAP = 0.6;

/** Répartition d'un total : l'anneau montre les parts, la légende donne chaque nombre et son pourcentage. */
export function DonutChart({ slices, unit }: { slices: Slice[]; unit: string }) {
  const [active, setActive] = useState<string | null>(null);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const shown = slices.filter((s) => s.value > 0);
  const current = shown.find((s) => s.key === active);
  return (
    <div className="donut" onMouseLeave={() => setActive(null)}>
      <div className="donut__figure" aria-hidden="true">
        <svg viewBox="0 0 120 120">
          {total === 0 && <circle className="donut__track" cx="60" cy="60" r="50" />}
          {shown.map((s, i) => {
            const share = (s.value / total) * 100;
            const length = shown.length > 1 ? Math.max(0.6, share - GAP) : 100;
            const offset = (shown.slice(0, i).reduce((sum, p) => sum + p.value, 0) / total) * 100;
            return (
              <circle
                key={s.key}
                className="donut__slice"
                data-dimmed={current !== undefined && current.key !== s.key}
                cx="60"
                cy="60"
                r="50"
                pathLength={100}
                stroke={s.color}
                strokeDasharray={`${length} ${100 - length}`}
                strokeDashoffset={-offset}
                onMouseEnter={() => setActive(s.key)}
              />
            );
          })}
        </svg>
        <div className="donut__center">
          <span className="donut__total">{formatInt(current ? current.value : total)}</span>
          <span className="donut__unit">{current ? current.label : unit}</span>
        </div>
      </div>
      <ul className="donut__legend">
        {slices.map((s) => (
          <li key={s.key} data-active={active === s.key} onMouseEnter={() => setActive(s.key)}>
            <span className="donut__key" style={{ background: s.color }} aria-hidden="true" />
            <span className="donut__label">{s.label}</span>
            <span className="donut__value">{formatInt(s.value)}</span>
            <span className="donut__share">{total ? formatRate(s.value / total) : '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
