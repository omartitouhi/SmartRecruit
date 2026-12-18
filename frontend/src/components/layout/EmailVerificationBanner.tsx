import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { isMocked } from '../../api/client';
import { mockVerificationLink } from '../../api/mock/auth';
import { useAuth } from '../../auth/context';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { Alert } from '../ui/States';

type Phase = 'idle' | 'sending' | 'sent' | 'checking';

/**
 * FE-AUTH-07 : tant que l'adresse e-mail du compte n'est pas confirmée (BE-AUTH-08), un bandeau propose de
 * renvoyer le lien. Postuler et publier une offre restent refusés (403) d'ici là.
 */
export function EmailVerificationBanner() {
  const { account, reloadAccount } = useAuth();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);

  if (!account || account.emailVerified !== false) return null;
  const email = account.email;

  async function resend() {
    setPhase('sending');
    setError(null);
    try {
      // L'email sert de repli si le jeton d'accès a expiré (le serveur traite alors la demande en anonyme).
      await authApi.resendVerification(email);
      setPhase('sent');
    } catch (err) {
      const ui = toUiError(err);
      setPhase('idle');
      if (ui.status === 409) {
        await reloadAccount().catch(() => null);
        return;
      }
      setError(ui.message);
    }
  }

  async function check() {
    setPhase('checking');
    setError(null);
    try {
      const me = await reloadAccount();
      if (me && me.emailVerified === false) setError('Votre adresse n’est pas encore confirmée : ouvrez le lien reçu par e-mail.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setPhase((p) => (p === 'checking' ? 'idle' : p));
    }
  }

  const demoLink = isMocked('auth') ? mockVerificationLink(account.id) : null;

  return (
    <div className="verify-banner">
      <Alert
        tone="warning"
        title="Confirmez votre adresse e-mail"
        action={
          <div className="verify-banner__actions">
            <Button variant="ghost" onClick={check} loading={phase === 'checking'} disabled={phase === 'sending'}>
              J’ai confirmé
            </Button>
            <Button onClick={resend} loading={phase === 'sending'} disabled={phase === 'checking'}>
              {phase === 'sent' ? 'Renvoyer à nouveau' : 'Renvoyer l’e-mail'}
            </Button>
          </div>
        }
      >
        {phase === 'sent' ? (
          <>Un nouveau lien vient d’être envoyé à <b>{email}</b>. Il est valable 24 heures ; pensez à vérifier vos indésirables.</>
        ) : (
          <>
            Un lien de confirmation a été envoyé à <b>{email}</b>. Tant que l’adresse n’est pas confirmée, vous ne pouvez ni
            postuler ni publier d’offre.
          </>
        )}
        {error && <p className="verify-banner__error">{error}</p>}
        {demoLink && (
          <p className="verify-banner__demo">
            Mode démonstration : <Link to={demoLink}>ouvrir le lien de confirmation</Link>
          </p>
        )}
      </Alert>
    </div>
  );
}
