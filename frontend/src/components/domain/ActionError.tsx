import type { UiError } from '../../lib/errors';
import { ButtonLink } from '../ui/Button';
import { Alert } from '../ui/States';

/** FE-SUB-01 : erreur d'une action ; une limite de l'offre gratuite (402) renvoie vers l'abonnement. */
export function ActionError({ error }: { error: string | UiError }) {
  if (typeof error === 'string') return <Alert tone="error">{error}</Alert>;
  return (
    <Alert
      tone="error"
      action={
        error.status === 402 && (
          <ButtonLink variant="ghost" to="/recruiter/subscription">
            Voir l’abonnement
          </ButtonLink>
        )
      }
    >
      {error.message}
    </Alert>
  );
}
