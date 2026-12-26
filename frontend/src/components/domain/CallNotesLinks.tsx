import { callNotesApi } from '../../api/callNotes';
import { useAsync } from '../../lib/useAsync';
import { ButtonLink } from '../ui/Button';

/** Depuis une candidature : les notes de l'IA de chaque tour d'entretien ; rien quand il n'y en a pas. */
export function CallNotesLinks({ applicationId }: { applicationId: string }) {
  const state = useAsync(() => callNotesApi.state(applicationId).catch(() => null), [applicationId]);
  const rounds = state.data?.rounds ?? [];
  if (rounds.length === 0) return null;
  return (
    <span className="detail-actions">
      {rounds.map((round) => (
        <ButtonLink key={round} variant="ghost" to={`/recruiter/interview-notes/${applicationId}?round=${round}`}>
          {rounds.length === 1 ? 'Relire les notes de l’entretien' : `Relire les notes de l’entretien ${round}`}
        </ButtonLink>
      ))}
    </span>
  );
}
