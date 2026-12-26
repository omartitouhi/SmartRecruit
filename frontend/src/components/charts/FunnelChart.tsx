import { formatInt, formatRate } from '../../lib/format';

export interface FunnelStage {
  key: string;
  label: string;
  value: number;
  /** Part de l'étape précédente, de 0 à 1 ; null pour la première. */
  rate: number | null;
}

const HEIGHT = 100;
/** Une étape vide garde un trait visible. */
const half = (value: number, max: number) => Math.max(0.8, (value / max) * (HEIGHT / 2));

/** Du haut de cette étape à celui de la suivante, en courbe. */
function shape(from: number, to: number) {
  const mid = HEIGHT / 2;
  return `M0 ${mid - from} C55 ${mid - from} 45 ${mid - to} 100 ${mid - to} V${mid + to} C45 ${mid + to} 55 ${mid + from} 0 ${mid + from}Z`;
}

/** Entonnoir : la hauteur de chaque étape suit le nombre de candidatures qui l'ont atteinte. */
export function FunnelChart({ stages }: { stages: FunnelStage[] }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <ul className="funnel">
      {stages.map((stage, i) => {
        const from = half(stage.value, max);
        const to = i + 1 < stages.length ? half(stages[i + 1].value, max) : from;
        return (
          <li key={stage.key} className="funnel__stage">
            <span className="funnel__label">{stage.label}</span>
            <span className="funnel__value">{formatInt(stage.value)}</span>
            <svg className="funnel__shape" viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
              <path d={shape(from, to)} style={{ fill: `var(--viz-step-${Math.min(i + 1, 4)})` }} />
            </svg>
            {stage.rate !== null && (
              <span className="funnel__rate">
                <strong>{formatRate(stage.rate)}</strong> de l’étape précédente
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
