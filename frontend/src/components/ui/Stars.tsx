import { formatScore } from '../../lib/format';

/** « ★★★★☆ » avec un libellé lisible par les lecteurs d'écran. */
export function Stars({ value }: { value: number }) {
  const rounded = Math.round(value);
  return (
    <span className="stars" role="img" aria-label={`Note : ${formatScore(value).replace(/,0$/, '')} sur 5`}>
      {'★'.repeat(rounded)}
      <span className="stars__off">{'★'.repeat(5 - rounded)}</span>
    </span>
  );
}
