import type { OfferWarning } from '../../api/tracker';
import { Alert } from '../ui/States';

/** FE-TRACK-11 : passages d'une offre à vérifier (AI-TRACK-07). Rien sans alerte : une liste vide ne garantit pas l'offre. */
export function OfferWarnings({ warnings }: { warnings: OfferWarning[] }) {
  if (!warnings.length) return null;
  return (
    <Alert tone="warning" title="À vérifier avant de répondre à cette offre">
      <ul className="offer-warnings">
        {warnings.map((w) => (
          <li key={w.code}>
            <strong>{w.title}</strong>
            <q translate="no">{w.quote}</q>
            <span>{w.advice}</span>
          </li>
        ))}
      </ul>
    </Alert>
  );
}
