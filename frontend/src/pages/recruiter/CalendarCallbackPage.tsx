import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { calendarApi, isCalendarProvider, CALENDAR_LABEL } from '../../api/calendar';
import { ButtonLink } from '../../components/ui/Button';
import { Alert, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { useDocumentTitle } from '../../lib/useAsync';

/** Ce que le lien de retour permet de dire sans appeler le backend : null quand le code peut être échangé. */
function precheck(provider: string | undefined, params: URLSearchParams): string | null {
  if (!isCalendarProvider(provider)) return 'Agenda inconnu.';
  const denied = params.get('error');
  if (denied) {
    return denied === 'access_denied'
      ? 'Vous avez refusé l’accès : aucun agenda n’a été connecté.'
      : `${CALENDAR_LABEL[provider]} a refusé la connexion.`;
  }
  if (!params.get('code') || !params.get('state')) {
    return 'Le lien de retour est incomplet : relancez la connexion depuis votre profil.';
  }
  return null;
}

/**
 * FE-INT-04 — page de retour OAuth (/recruiter/calendar/callback/:provider) : remet le code et le state au backend,
 * puis revient au profil. Le state n'est valable qu'une fois : l'appel n'est fait qu'une seule fois.
 */
export function CalendarCallbackPage() {
  useDocumentTitle('Connexion de l’agenda');
  const { provider } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const notify = useToast();
  const started = useRef(false);
  const [failure, setFailure] = useState<string | null>(null);
  const invalid = precheck(provider, params);

  useEffect(() => {
    if (invalid || started.current || !isCalendarProvider(provider)) return;
    started.current = true;
    calendarApi
      .complete(provider, params.get('code') ?? '', params.get('state') ?? '')
      .then((connection) => {
        notify(`${connection.label} connecté.`);
        navigate('/recruiter/profile', { replace: true });
      })
      .catch((err) => setFailure(toUiError(err).message));
  }, [invalid, provider, params, navigate, notify]);

  const error = invalid ?? failure;
  if (!error) return <PageSkeleton />;
  return (
    <div className="page page--doc">
      <h1 className="page-head__title">Connexion de l’agenda</h1>
      <Alert
        tone="error"
        title="Agenda non connecté"
        action={<ButtonLink variant="ghost" to="/recruiter/profile">Retour à mon profil</ButtonLink>}
      >
        {error}
      </Alert>
    </div>
  );
}
