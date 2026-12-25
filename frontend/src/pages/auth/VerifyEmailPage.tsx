import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authApi } from '../../api/auth';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Alert, Skeleton } from '../../components/ui/States';
import { toUiError } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useAsync';
import { AuthShell } from './AuthShell';

type Outcome = { state: 'pending' } | { state: 'verified' } | { state: 'failed'; status: number | null; message: string };

// The link is single-use: React's development double effect must not spend it twice.
const attempts = new Map<string, Promise<void>>();

function verifyOnce(token: string) {
  let attempt = attempts.get(token);
  if (!attempt) {
    attempt = authApi.verifyEmail(token);
    attempts.set(token, attempt);
  }
  return attempt;
}

/**
 * FE-AUTH-07 : page publique ouverte depuis le lien reçu par e-mail (/verify-email?token=…). Lien expiré, déjà
 * utilisé ou inconnu : message clair et renvoi d'un nouveau lien.
 */
export function VerifyEmailPage() {
  useDocumentTitle('Confirmation de l’adresse e-mail');
  const token = useSearchParams()[0].get('token') ?? '';
  const { status, account, reloadAccount } = useAuth();
  const [outcome, setOutcome] = useState<Outcome>({ state: 'pending' });

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    verifyOnce(token)
      .then(() => !cancelled && setOutcome({ state: 'verified' }))
      .catch((err) => {
        if (cancelled) return;
        const ui = toUiError(err);
        setOutcome({ state: 'failed', status: ui.status, message: ui.message });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Signed in: the next token must carry emailVerified=true before applying or publishing.
  const verified = outcome.state === 'verified';
  useEffect(() => {
    if (verified && status === 'authenticated') void reloadAccount().catch(() => null);
  }, [verified, status, reloadAccount]);

  if (!token) {
    return (
      <AuthShell title="Lien incomplet">
        <div className="form">
          <Alert tone="warning">Ce lien de confirmation ne contient pas de jeton. Demandez-en un nouveau ci-dessous.</Alert>
          <ResendForm />
        </div>
      </AuthShell>
    );
  }

  if (outcome.state === 'pending') {
    return (
      <AuthShell title="Confirmation en cours">
        <div className="form" aria-live="polite" aria-busy="true">
          <p className="muted">Vérification du lien…</p>
          <Skeleton height={44} />
        </div>
      </AuthShell>
    );
  }

  if (outcome.state === 'verified') {
    return (
      <AuthShell title="Adresse e-mail confirmée">
        <div className="form">
          <Alert tone="success" title="Merci !">
            Votre adresse est confirmée : vous pouvez désormais postuler et publier des offres. Si vous aviez préparé une
            candidature en créant votre compte, elle est envoyée.
          </Alert>
          {account ? (
            <ButtonLink to={HOME_BY_ROLE[account.role]} size="lg" block>
              Accéder à mon espace
            </ButtonLink>
          ) : (
            <ButtonLink to="/login" size="lg" block>
              Se connecter
            </ButtonLink>
          )}
        </div>
      </AuthShell>
    );
  }

  const title = outcome.status === 410 ? 'Lien expiré ou déjà utilisé' : 'Lien invalide';
  const message =
    outcome.status === 410 || outcome.status === 400
      ? outcome.message
      : `La confirmation n’a pas abouti : ${outcome.message}`;
  return (
    <AuthShell
      title={title}
      intro="Demandez un nouveau lien : il est valable 24 heures."
      aside={
        <Link className="text-link" to={account ? HOME_BY_ROLE[account.role] : '/login'}>
          {account ? 'Retour à mon espace' : 'Retour à la connexion'}
        </Link>
      }
    >
      <div className="form">
        <Alert tone="error">{message}</Alert>
        <ResendForm />
      </div>
    </AuthShell>
  );
}

/** Renvoi du lien : pour le compte connecté, sinon pour l'adresse saisie (réponse identique que le compte existe ou non). */
function ResendForm() {
  const { account, reloadAccount } = useAuth();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const target = account?.email ?? email.trim();
    if (!target) {
      setError('Renseignez votre adresse e-mail.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await authApi.resendVerification(target);
      setSentTo(target);
    } catch (err) {
      const ui = toUiError(err);
      if (ui.status === 409) {
        setAlreadyVerified(true);
        void reloadAccount().catch(() => null);
      } else {
        setError(ui.fieldErrors.email ?? ui.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (alreadyVerified) {
    return (
      <Alert tone="success" title="Adresse déjà confirmée">
        Votre adresse e-mail est déjà vérifiée, aucun nouveau lien n’est nécessaire.
      </Alert>
    );
  }
  if (sentTo) {
    return (
      <Alert tone="success" title="Vérifiez votre boîte mail">
        {account
          ? `Un nouveau lien vient d’être envoyé à ${sentTo}.`
          : `Si un compte non confirmé existe pour ${sentTo}, un nouveau lien vient d’y être envoyé.`}
      </Alert>
    );
  }
  return (
    <form className="form" onSubmit={onSubmit} noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      {!account && (
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      )}
      <Button type="submit" size="lg" block loading={submitting}>
        Renvoyer le lien de confirmation
      </Button>
    </form>
  );
}
