import { useState } from 'react';
import { formatDateTimeLong, formatDuration, INTERVIEW_MODE_LABEL } from '../../lib/format';
import { interviewState, isLink } from '../../lib/interview';
import type { Interview } from '../../types';
import { InterviewStatusTag } from '../ui/Tag';

/**
 * État (Proposé / Confirmé / Annulé), date confirmée ou créneaux proposés, durée, format et lieu (ou lien cliquable)
 * d'un entretien (EXT-APP-02, BE-INT-01/02). `hideSlots` laisse la liste des créneaux à un sélecteur (côté candidat).
 */
export function InterviewSummary({ interview, hideSlots = false }: { interview: Interview; hideSlots?: boolean }) {
  // Read once per mount: the label does not need to flip while the page is open.
  const [mountedAt] = useState(() => Date.now());
  const state = interviewState(interview);
  const past = interview.scheduledAt ? new Date(interview.scheduledAt).getTime() < mountedAt : false;
  const slots = state === 'PROPOSED' && !hideSlots ? (interview.slots ?? []) : [];
  return (
    <dl className="props interview-summary">
      {state && (
        <>
          <dt>État</dt>
          <dd>
            <InterviewStatusTag status={state} />
          </dd>
        </>
      )}
      {state === 'CONFIRMED' && interview.scheduledAt && (
        <>
          <dt>Date</dt>
          <dd>
            <span className="cell-strong">{formatDateTimeLong(interview.scheduledAt)}</span>
            {past && <span className="muted"> · passé</span>}
          </dd>
        </>
      )}
      {slots.length > 0 && (
        <>
          <dt>Créneaux</dt>
          <dd>
            <ul className="slot-list">
              {slots.map((slot) => (
                <li key={slot.id}>{formatDateTimeLong(slot.startsAt)}</li>
              ))}
            </ul>
          </dd>
        </>
      )}
      {state !== 'CANCELLED' && (
        <>
          <dt>Durée</dt>
          <dd>{formatDuration(interview.durationMinutes)}</dd>
          <dt>Format</dt>
          <dd>{INTERVIEW_MODE_LABEL[interview.mode]}</dd>
          {interview.location && (
            <>
              <dt>{interview.mode === 'VIDEO' ? 'Lien' : 'Lieu'}</dt>
              <dd className="interview-summary__location">
                {isLink(interview.location) ? (
                  <a className="text-link" href={interview.location.trim()} target="_blank" rel="noopener noreferrer">
                    {interview.location}
                  </a>
                ) : (
                  interview.location
                )}
              </dd>
            </>
          )}
        </>
      )}
    </dl>
  );
}
