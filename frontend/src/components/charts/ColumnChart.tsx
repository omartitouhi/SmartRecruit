import { formatInt } from '../../lib/format';

export interface Column {
  key: string;
  /** Sous la colonne. */
  label: string;
  /** Au survol et pour les lecteurs d'écran. */
  name: string;
  value: number;
}

/** Graduations entières, quatre intervalles au plus. */
function ticksFor(max: number) {
  const rough = Math.max(1, max) / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 1;
  const count = Math.ceil(Math.max(1, max) / step);
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

/** Évolution dans le temps : une colonne par période, la valeur exacte au survol ou au clavier. */
export function ColumnChart({ columns }: { columns: Column[] }) {
  const ticks = ticksFor(Math.max(0, ...columns.map((c) => c.value)));
  const top = ticks[ticks.length - 1];
  return (
    <div className="columns">
      <div className="columns__grid" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className="columns__line" style={{ bottom: `${(t / top) * 100}%` }}>
            <span>{formatInt(t)}</span>
          </span>
        ))}
      </div>
      <ul className="columns__plot">
        {columns.map((c) => (
          // Focusable, so that the exact value shows without a mouse.
          <li key={c.key} className="columns__item" tabIndex={0}>
            <span className="visually-hidden">{c.name}</span>
            <span className="columns__bar" style={{ height: `${(c.value / top) * 100}%` }}>
              <span className="columns__value">{formatInt(c.value)}</span>
            </span>
            <span className="columns__label" aria-hidden="true">
              {c.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
