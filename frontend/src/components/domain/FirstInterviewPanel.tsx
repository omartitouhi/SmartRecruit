import { useState } from 'react';
import { toUiError } from '../../lib/errors';
import { summaryTag } from '../../lib/firstInterview';
import { formatDateTime } from '../../lib/format';
import type { Application, FirstInterviewSummary } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

export type InviteToFirstInterview = (applicationIds: string[]) => Promise<{ done: string[]; failed: { id: string; error: string }[] }>;

/** FE-AIINT-03 — où en est le premier entretien d'un candidat : l'inviter, puis lire ses réponses. */
export function FirstInterviewPanel({ application, interview, onInvite }: {
  application: Application;
  interview?: FirstInterviewSummary;
  onInvite?: InviteToFirstInterview;
}) {
  const notify = useToast();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'].includes(application.status);
  const canInvite = onInvite && active && (!interview || interview.expired);
  if (!interview && !canInvite) return null;

  async function invite() {
    setBusy(true);
    setError(null);
    try {
      const { failed } = await onInvite!([application.id]);
      if (failed.length) setError(failed[0].error);
      else notify('Invitation envoyée : le candidat répond quand il veut.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Premier entretien">
      <h3 className="detail-sub">Premier entretien</h3>
      <div className="stack">
        {interview && (
          <p>
            <Tag tone={summaryTag(interview).tone}>{summaryTag(interview).label}</Tag>{' '}
            {(interview.status === 'INVITED' || interview.status === 'IN_PROGRESS') && !interview.expired && (
              <span className="muted">{`Réponse attendue avant le ${formatDateTime(interview.expiresAt)}`}</span>
            )}
          </p>
        )}
        <span className="detail-actions">
          {interview?.status === 'COMPLETED' && (
            <ButtonLink variant="ghost" to={`/recruiter/first-interviews/${application.id}`}>
              Lire les réponses
            </ButtonLink>
          )}
          {canInvite && (
            <Button variant="ghost" loading={busy} onClick={invite}>
              {interview ? 'Redonner du temps' : 'Inviter au premier entretien'}
            </Button>
          )}
        </span>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </section>
  );
}
