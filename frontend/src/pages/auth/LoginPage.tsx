import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { isMocked } from '../../api/client';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../../api/mock/seed';
import { HOME_BY_ROLE, useAuth } from '../../auth/context';
import { GuestOnly } from '../../auth/RequireRole';
import { OAuthButtons } from '../../components/domain/OAuthButtons';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { safeNext } from '../../lib/audience';
import { toUiError } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useAsync';
import { AuthShell } from './AuthShell';

export function LoginPage() {
  useDocumentTitle('Connexion');
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const registeredEmail = (useLocation().state as { email?: string } | null)?.email;
  const [email, setEmail] = useState(registeredEmail ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** null : pas encore demandé (FE-AUTH-07). */
  const [code, setCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Renseignez votre email et votre mot de passe.');
      return;
    }
    if (code !== null && !code.trim()) {
      setError('Saisissez le code de votre application, ou un code de secours.');
      return;
    }
    void signIn(email, password, code?.trim());
  }

  async function signIn(loginEmail: string, loginPassword: string, loginCode?: string) {
    setSubmitting(true);
    setError(null);
    try {
      const account = await (loginCode ? login(loginEmail, loginPassword, loginCode) : login(loginEmail, loginPassword));
      navigate(next ?? HOME_BY_ROLE[account.role], { replace: true });
    } catch (err) {
      const ui = toUiError(err);
      if (ui.status === 428) {
        setCode('');
        setSubmitting(false);
        return;
      }
      setError(
        ui.status === 401
          ? /désactivé/.test(ui.message) // said only after the right password
            ? 'Ce compte est désactivé. Contactez un administrateur.'
            : loginCode
              ? 'Code incorrect ou déjà utilisé. Attendez le suivant.'
              : 'Email ou mot de passe incorrect.'
          : ui.status === 429
            ? 'Trop de tentatives sur ce compte. Il est bloqué 15 minutes.'
            : ui.message,
      );
      setSubmitting(false);
    }
  }

  return (
    <GuestOnly busy={submitting}>
      <AuthShell
        title="Connexion"
        intro="Retrouvez vos offres, vos candidatures et l’explication de chaque score."
        aside={
          <>
            Pas encore de compte ?{' '}
            <Link className="text-link" to={next ? `/register?next=${encodeURIComponent(next)}` : '/register'}>
              Créer un compte
            </Link>
          </>
        }
      >
        <form className="form" onSubmit={onSubmit} noValidate>
          {params.get('registered') && !error && (
            <Alert tone="success" title="Compte créé">
              Un lien de confirmation vous a été envoyé par e-mail : ouvrez-le pour pouvoir postuler ou publier des offres.
              Connectez-vous dès maintenant avec votre email et votre mot de passe.
            </Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          {code !== null && (
            <TextField
              label="Code de vérification"
              autoComplete="one-time-code"
              maxLength={20}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              hint="Les 6 chiffres de votre application, ou un code de secours."
              autoFocus
            />
          )}
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setCode(null);
            }}
            autoFocus
            required
          />
          <TextField
            label="Mot de passe"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="auth__row">
            <Link className="text-link" to="/forgot-password">
              Mot de passe oublié ?
            </Link>
          </div>
          <Button type="submit" size="lg" block loading={submitting}>
            Se connecter
          </Button>
        </form>
        <OAuthButtons next={next} />

        {isMocked('auth') && (
          <div className="demo-accounts">
            <p className="muted">Comptes de démonstration : un clic pour se connecter</p>
            <div className="demo-accounts__list">
              {Object.entries(DEMO_ACCOUNTS).map(([role, demoEmail]) => (
                <button
                  key={role}
                  type="button"
                  className="btn btn--ghost"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(demoEmail);
                    setPassword(DEMO_PASSWORD);
                    void signIn(demoEmail, DEMO_PASSWORD);
                  }}
                >
                  {role === 'candidate' ? 'Candidat·e' : role === 'recruiter' ? 'Recruteur·se' : 'Admin'}
                </button>
              ))}
            </div>
          </div>
        )}
      </AuthShell>
    </GuestOnly>
  );
}
