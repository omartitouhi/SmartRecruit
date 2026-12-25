import { formatDateTimeLong } from '../../lib/format';
import type { MyFirstInterview } from '../../types';
import { ButtonLink } from '../ui/Button';

/** FE-AIINT-02 — le premier entretien, depuis la candidature. */
export function MyFirstInterviewNotice({ applicationId, interviews }: { applicationId: string; interviews: MyFirstInterview[] }) {
  const interview = interviews.find((i) => i.applicationId === applicationId);
  if (!interview) return null;
  const { status, open, expired, expiresAt } = interview;
  return (
    <section className="first-interview__notice" aria-label="Premier entretien">
      <h3 className="detail-sub">Premier entretien</h3>
      <div className="stack">
        {open && <p>{`Répondez quand vous voulez, jusqu’au ${formatDateTimeLong(expiresAt)}.`}</p>}
        {expired && <p>Le délai de réponse est dépassé.</p>}
        {status === 'COMPLETED' && <p>Vos réponses sont envoyées. Un recruteur les lit et décide.</p>}
        {status === 'ERASED' && <p>Vos réponses ont été effacées.</p>}
        {(open || status === 'COMPLETED') && (
          <span>
            <ButtonLink variant={open ? 'primary' : 'ghost'} to={`/candidate/first-interview/${applicationId}`}>
              {status === 'COMPLETED' ? 'Relire mes réponses' : status === 'IN_PROGRESS' ? 'Reprendre l’entretien' : 'Voir l’invitation'}
            </ButtonLink>
          </span>
        )}
      </div>
    </section>
  );
}
