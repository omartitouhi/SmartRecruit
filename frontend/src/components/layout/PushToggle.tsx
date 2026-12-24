import { useEffect, useState } from 'react';
import { disablePush, enablePush, pushState, type PushState } from '../../lib/push';
import { toUiError } from '../../lib/errors';

/** BE-NOTIF-03 : recevoir aussi les notifications sur cet appareil, application fermée. Rien quand c'est impossible. */
export function PushToggle({ accountId }: { accountId: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    pushState()
      .then((s) => current && setState(s))
      .catch(() => undefined); // like the bell, never disturbs the page
    return () => {
      current = false;
    };
  }, []);

  if (!state) return null;

  async function toggle({ publicKey, enabled }: PushState) {
    setBusy(true);
    setError(null);
    try {
      await (enabled ? disablePush() : enablePush(accountId, publicKey));
      setState({ publicKey, enabled: !enabled });
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bell__push">
      <label>
        <input type="checkbox" checked={state.enabled} disabled={busy} onChange={() => void toggle(state)} /> Recevoir aussi sur cet appareil,
        application fermée
      </label>
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
