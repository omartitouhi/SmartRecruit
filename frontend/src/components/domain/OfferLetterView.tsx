import { CONTRACT_LABEL, formatDateTime, formatDay } from '../../lib/format';
import { EVENT_LABEL, grossSalary } from '../../lib/offers';
import type { OfferEvent, OfferTerms } from '../../types';

export function OfferTermsList({ terms }: { terms: OfferTerms }) {
  return (
    <dl className="props">
      <dt>Poste</dt>
      <dd className="cell-strong">{terms.jobTitle}</dd>
      <dt>Contrat</dt>
      <dd>{CONTRACT_LABEL[terms.contractType]}</dd>
      <dt>Salaire</dt>
      <dd>{grossSalary(terms.salary)}</dd>
      <dt>Premier jour</dt>
      <dd>{formatDay(terms.startDate)}</dd>
      {terms.endDate && (
        <>
          <dt>Fin du contrat</dt>
          <dd>{formatDay(terms.endDate)}</dd>
        </>
      )}
      {terms.trialMonths && (
        <>
          <dt>Période d’essai</dt>
          <dd>{`${terms.trialMonths} mois`}</dd>
        </>
      )}
      <dt>Lieu</dt>
      <dd>{terms.location}</dd>
      {terms.benefits && (
        <>
          <dt>Avantages</dt>
          <dd>{terms.benefits}</dd>
        </>
      )}
      <dt>Réponse avant le</dt>
      <dd>{formatDay(terms.answerBy)}</dd>
    </dl>
  );
}

/** Le texte de la lettre, tel que le candidat le signe. */
export function LetterText({ text }: { text: string }) {
  return (
    <div className="offer-letter" role="document" aria-label="Lettre de proposition">
      {text}
    </div>
  );
}

export function OfferHistory({ history, nameOf }: { history: OfferEvent[]; nameOf?: (id: string) => string | undefined }) {
  return (
    <ol className="offer-history" aria-label="Historique de la proposition">
      {[...history].reverse().map((event, i) => (
        <li key={history.length - i}>
          <p>
            <span className="cell-strong">{EVENT_LABEL[event.type]}</span>{' '}
            <span className="muted">
              {formatDateTime(event.at)}
              {event.actorId && nameOf?.(event.actorId) && ` · ${nameOf(event.actorId)}`}
            </span>
          </p>
          {event.message && <p className="human-review__text">{event.message}</p>}
          {(event.salary || event.startDate) && (
            <p className="muted">
              {event.salary && `Salaire souhaité : ${grossSalary(event.salary)}. `}
              {event.startDate && `Début souhaité : ${formatDay(event.startDate)}.`}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
