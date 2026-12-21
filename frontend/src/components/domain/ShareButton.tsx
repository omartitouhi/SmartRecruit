import { useState } from 'react';
import { Button } from '../ui/Button';
import { useToast } from '../ui/toast';

/** FE-JOB-06 — copie l'adresse publique d'une page, lisible sans compte. */
export function ShareButton({ path, label = 'Copier le lien', about }: { path: string; label?: string; about?: string }) {
  const notify = useToast();
  // Without clipboard access (http, permission refused) the address is shown, ready to be copied by hand.
  const [manual, setManual] = useState<string | null>(null);

  async function copy() {
    const url = `${location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setManual(null);
      notify('Lien copié : il s’ouvre sans compte.');
    } catch {
      setManual(url);
    }
  }

  return (
    <>
      <Button variant="ghost" onClick={copy} aria-label={about ? `${label} : ${about}` : undefined}>
        {label}
      </Button>
      {manual && <input className="input share-link" readOnly aria-label="Lien à copier" value={manual} autoFocus onFocus={(e) => e.target.select()} />}
    </>
  );
}
