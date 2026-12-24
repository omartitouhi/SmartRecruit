import { useEffect, useState } from 'react';

/** L'heure courante, rafraîchie toutes les `every` millisecondes. */
export function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
