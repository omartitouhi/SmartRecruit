import { APPLICATION_STATUS, formatDateTime } from '../../lib/format';
import { REJECTION_REASON } from '../../lib/rejection';
import type { StatusHistoryEntry } from '../../types';

/** Historique d'une candidature, avec le message du recruteur quand il en a laissé un (EXT-APP-01). */
export function StatusTimeline({ history, messageLabel = 'Message au candidat', team = false }: {
  history: StatusHistoryEntry[];
  messageLabel?: string;
  /** Vue entreprise : étapes du pipeline et déplacements automatiques (BE-PIPE-04). */
  team?: boolean;
}) {
  return (
    <ol className="timeline">
      {history.map((h, i) => (
        <li key={i}>
          <span className="timeline__dot" aria-hidden="true" />
          <span>
            <span className="cell-strong">{APPLICATION_STATUS[h.status].label}</span>
            {team && h.stageName && h.stageName !== APPLICATION_STATUS[h.status].label && <span> · {h.stageName}</span>}
            <span className="muted"> · {formatDateTime(h.changedAt)}</span>
            {team && h.changedBy === null && <span className="muted"> · Déplacée par une règle</span>}
            {h.rejectionReason && <span className="muted"> · Motif : {REJECTION_REASON[h.rejectionReason].label.toLowerCase()}</span>}
            {h.message && (
              <blockquote className="timeline__message">
                <span className="visually-hidden">{messageLabel} : </span>
                {h.message}
              </blockquote>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
