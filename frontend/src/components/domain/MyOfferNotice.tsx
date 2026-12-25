import { MY_OFFER_STATUS } from '../../lib/offers';
import { formatDay } from '../../lib/format';
import type { MyOfferLetter } from '../../types';
import { ButtonLink } from '../ui/Button';
import { Tag } from '../ui/Tag';

/** FE-OFFER-02 — la proposition reçue, depuis la candidature acceptée. */
export function MyOfferNotice({ applicationId, letters }: { applicationId: string; letters: MyOfferLetter[] }) {
  const letter = letters.find((l) => l.applicationId === applicationId);
  if (!letter) return null;
  const { label, tone } = MY_OFFER_STATUS[letter.status];
  return (
    <section aria-label="Proposition d’embauche">
      <h3 className="detail-sub">Proposition d’embauche</h3>
      <div className="stack">
        <p>
          <Tag tone={tone}>{label}</Tag> {letter.status === 'SENT' && !letter.expired && `Répondez avant le ${formatDay(letter.terms.answerBy)}.`}
          {letter.expired && 'Le délai de réponse est dépassé.'}
        </p>
        <span>
          <ButtonLink to={`/candidate/offers/${applicationId}`}>
            {letter.status === 'SIGNED' ? 'Préparer mon arrivée' : 'Lire la proposition'}
          </ButtonLink>
        </span>
      </div>
    </section>
  );
}
