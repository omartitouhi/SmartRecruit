import { useState } from 'react';
import { formatDateTimeLong, formatDuration, INTERVIEW_MODE_LABEL, INTERVIEW_TYPE_LABEL } from '../../lib/format';
import { heldInApp, interviewState, isLink } from '../../lib/interview';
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
          {interview.type && (
            <>
              <dt>Type</dt>
              <dd>{INTERVIEW_TYPE_LABEL[interview.type]}</dd>
            </>
          )}
          <dt>Durée</dt>
          <dd>{formatDuration(interview.durationMinutes)}</dd>
          <dt>Format</dt>
          <dd>{INTERVIEW_MODE_LABEL[interview.mode]}</dd>
          {heldInApp(interview) && (
            <>
              <dt>Lieu</dt>
              <dd>Dans SmartRecruit, sans rien installer</dd>
            </>
          )}
          {interview.location && !heldInApp(interview) && (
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
