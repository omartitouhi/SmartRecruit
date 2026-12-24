import { useState } from 'react';
import { authApi } from '../../api/auth';
import { toUiError } from '../../lib/errors';
import { isOAuthProvider, OAUTH_LABEL, rememberOAuth, type OAuthProvider } from '../../lib/oauth';
import { useAsync } from '../../lib/useAsync';
import type { RegisterRequest } from '../../api/auth';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';

/** FE-AUTH-06 : un bouton par fournisseur configuré, rien sinon. `role` : à l'inscription seulement. */
export function OAuthButtons({ role = null, next }: { role?: RegisterRequest['role'] | null; next: string | null }) {
  // The password form stays usable without them.
  const providers = useAsync(() => authApi.oauthProviders().catch(() => [] as string[]), []);
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = (providers.data ?? []).filter(isOAuthProvider);
  if (!shown.length) return null;

  async function go(provider: OAuthProvider) {
    setBusy(provider);
    setError(null);
    try {
      const { url, state } = await authApi.oauthAuthorization(provider, role);
      rememberOAuth({ state, next, role });
      window.location.assign(url);
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(null);
    }
  }

  return (
    <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
      {error && <Alert tone="error">{error}</Alert>}
      {shown.map((provider) => (
        <Button key={provider} variant="ghost" block loading={busy === provider} disabled={busy !== null} onClick={() => go(provider)}>
          Continuer avec {OAUTH_LABEL[provider]}
        </Button>
      ))}
    </div>
  );
}
