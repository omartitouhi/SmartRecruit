import { useState } from 'react';
import { toUiError } from './errors';

/** Une action à la fois : `busy` porte la clé de celle qui est en cours, `error` le message de la dernière qui a échoué. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return { busy, error, setError, run };
}
