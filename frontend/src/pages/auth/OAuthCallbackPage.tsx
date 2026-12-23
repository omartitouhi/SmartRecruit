import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { ButtonLink } from '../../components/ui/Button';
import { Alert, PageSkeleton } from '../../components/ui/States';
import { safeNext } from '../../lib/audience';
import { toUiError } from '../../lib/errors';
import { isOAuthProvider, OAUTH_LABEL, takeOAuth } from '../../lib/oauth';
import { useDocumentTitle } from '../../lib/useAsync';

const EXPIRED = 'La connexion a expiré ou n’a pas commencé dans cet onglet. Réessayez.';

/** FE-AUTH-06 : retour de Google ou LinkedIn (/oauth/callback/:provider). Le code ne sert qu'une fois. */
export function OAuthCallbackPage() {
  useDocumentTitle('Connexion');
  const { provider } = useParams();
  const [params] = useSearchParams();
  const { loginWithProvider } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState<{ message: string; unknown: boolean } | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function finish() {
      const pending = takeOAuth();
      const code = params.get('code');
      const state = params.get('state');
      if (!isOAuthProvider(provider)) return setError({ message: 'Fournisseur inconnu.', unknown: false });
      if (params.get('error')) return setError({ message: `La connexion avec ${OAUTH_LABEL[provider]} a été annulée ou refusée.`, unknown: false });
      // A state this tab did not create: the link may come from someone else.
      if (!code || !state || pending?.state !== state) return setError({ message: EXPIRED, unknown: false });
      try {
        const account = await loginWithProvider(provider, code, state);
        navigate(safeNext(pending.next) ?? HOME_BY_ROLE[account.role], { replace: true });
      } catch (err) {
        const ui = toUiError(err);
        setError({ message: ui.message, unknown: ui.status === 404 });
      }
    }
    void finish();
  }, [provider, params, loginWithProvider, navigate]);

  if (!error) return <PageSkeleton />;
  return (
    <div className="page page--doc">
      <h1 className="page-head__title">Connexion</h1>
      <Alert
        tone="error"
        title="Connexion impossible"
        action={
          <ButtonLink variant="ghost" to={error.unknown ? '/register' : '/login'}>
            {error.unknown ? 'Créer un compte' : 'Réessayer'}
          </ButtonLink>
        }
      >
        {error.message}
      </Alert>
    </div>
  );
}
