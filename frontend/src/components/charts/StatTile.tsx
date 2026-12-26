import type { ReactNode } from 'react';
import { ChartIcon, type ChartIconName } from './ChartIcon';

/** Un chiffre clé : pictogramme, libellé, valeur, puis un détail ou un lien. */
export function StatTile({ icon, label, value, unit, detail, compact = false, attention = false }: {
  icon: ChartIconName;
  label: string;
  value: ReactNode;
  unit?: string;
  detail?: ReactNode;
  /** Pictogramme à gauche, pour les chiffres secondaires. */
  compact?: boolean;
  /** Le chiffre demande une action. */
  attention?: boolean;
}) {
  return (
    <div className={`panel tile stat${compact ? ' stat--compact' : ''}${attention ? ' stat--attention' : ''}`}>
      <span className="stat__icon">
        <ChartIcon name={icon} />
      </span>
      <div className="stat__body">
        <p className="tile__label">{label}</p>
        <p className="tile__value">
          {value}
          {unit && <span className="tile__unit"> {unit}</span>}
        </p>
        {detail && <div className="stat__detail">{detail}</div>}
      </div>
    </div>
  );
}
