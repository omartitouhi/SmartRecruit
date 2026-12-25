import { useState, type FormEvent } from 'react';
import { applicationsApi } from '../../api/applications';
import type { CopilotAction } from '../../api/copilot';
import { messagesApi } from '../../api/messages';
import { sourcingApi } from '../../api/talents';
import { APPLICATIONS_CHANGED_EVENT } from '../../lib/copilot';
import { toUiError } from '../../lib/errors';
import { pluralize } from '../../lib/format';
import { STATUS_MESSAGE_MAX } from '../../lib/interview';
import { fillTemplate } from '../../lib/messageTemplate';
import { REJECTION_OPTIONS } from '../../lib/rejection';
import type { RejectionReason } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';

type Failure = { ref: string; label: string; error: string };

const TITLE: Record<CopilotAction['type'], string> = {
  REJECT: 'Refus à confirmer',
  MESSAGE: 'Message à confirmer',
  MOVE: 'Changement d’étape à confirmer',
  INVITE: 'Invitation à confirmer',
};

/** AI-COPILOT-01 — action préparée par le copilote : le recruteur relit, corrige, puis confirme avec ses propres droits. */
export function CopilotActionCard({ action }: { action: CopilotAction }) {
  const { type, jobId, jobTitle, recipients, status, stageId, stageName } = action;
  const [kept, setKept] = useState(() => new Set(recipients.map((r) => r.ref)));
  const [message, setMessage] = useState(action.message);
  const [reason, setReason] = useState<RejectionReason | ''>(action.rejectionReason ?? '');
  const [issues, setIssues] = useState<{ reason?: string; message?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ done: number; failed: Failure[] } | 'dismissed' | null>(null);
  const chosen = recipients.filter((r) => kept.has(r.ref));

  /** One after the other, so that each person succeeds or fails on their own. */
  async function each(run: (r: (typeof recipients)[number]) => Promise<unknown>) {
    const failed: Failure[] = [];
    for (const r of chosen) {
      try {
        await run(r);
      } catch (err) {
        failed.push({ ref: r.ref, label: r.label, error: toUiError(err).message });
      }
    }
    return { done: chosen.length - failed.length, failed };
  }

  async function move() {
    const { updated, failed } = await applicationsApi.bulkMove({
      applicationIds: chosen.map((r) => r.applicationId!),
      status: type === 'REJECT' ? 'REJECTED' : status!,
      ...(stageId ? { stageId } : {}),
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(type === 'REJECT' && reason ? { rejectionReason: reason } : {}),
    });
    return {
      done: updated.length,
      failed: failed.map((f) => {
        const person = recipients.find((r) => r.applicationId === f.applicationId);
        return { ref: f.applicationId, label: person?.label ?? '', error: f.error };
      }),
    };
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    const found: typeof issues = {};
    if (type === 'REJECT' && !reason) found.reason = 'Choisissez un motif : le candidat saura quoi améliorer.';
    if (type === 'MESSAGE' && !message.trim()) found.message = 'Écrivez le message à envoyer.';
    setIssues(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError(null);
    try {
      setResult(
        type === 'INVITE'
          ? await each((r) => sourcingApi.invite(jobId, r.candidateId!))
          : type === 'MESSAGE'
            ? await each((r) => messagesApi.send(r.applicationId!, fillTemplate(message.trim(), { prenom: r.firstName, offre: jobTitle })))
            : await move(),
      );
      window.dispatchEvent(new Event(APPLICATIONS_CHANGED_EVENT));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (result === 'dismissed') return <p className="copilot-action muted">Action ignorée : rien n’a été envoyé.</p>;
  if (result) {
    return (
      <div className="copilot-action" role="status">
        {result.done > 0 && (
          <p className="cell-strong">
            {type === 'REJECT'
              ? `${pluralize(result.done, 'candidature')} : refus enregistré.`
              : type === 'MOVE'
                ? `${pluralize(result.done, 'candidature')} : passage à « ${stageName ?? ''} » enregistré.`
                : `${pluralize(result.done, type === 'INVITE' ? 'invitation' : 'message')} : envoi terminé.`}
          </p>
        )}
        {result.failed.length > 0 && (
          <Alert tone="warning" title="Certaines personnes n’ont pas été traitées">
            <ul className="bulk__failures">
              {result.failed.map((f) => (
                <li key={f.ref}>
                  <span className="cell-strong">{f.label}</span> : {f.error}
                </li>
              ))}
            </ul>
          </Alert>
        )}
      </div>
    );
  }
  return (
    <form className="copilot-action" aria-label={TITLE[type]} onSubmit={confirm} noValidate>
      <p className="cell-strong">{TITLE[type]}</p>
      <p className="muted">
        {type === 'MOVE' ? `${jobTitle} · ${stageName ?? ''}` : jobTitle}
      </p>
      <fieldset className="copilot-action__people" disabled={busy}>
        <legend className="field__label">Destinataires</legend>
        {recipients.map((r) => (
          <label key={r.ref}>
            <input
              type="checkbox"
              checked={kept.has(r.ref)}
              onChange={() =>
                setKept((k) => {
                  const next = new Set(k);
                  if (!next.delete(r.ref)) next.add(r.ref);
                  return next;
                })
              }
            />{' '}
            {r.label}
          </label>
        ))}
      </fieldset>
      {type === 'REJECT' && (
        <SelectField
          label="Motif du refus"
          placeholder="Choisir un motif"
          value={reason}
          disabled={busy}
          onChange={(e) => setReason(e.target.value as RejectionReason | '')}
          options={REJECTION_OPTIONS}
          error={issues.reason}
        />
      )}
      {type === 'INVITE' ? (
        <p className="muted">Chaque personne reçoit une notification avec un lien vers l’offre.</p>
      ) : (
        <TextAreaField
          label={type === 'MESSAGE' ? 'Message aux candidats' : 'Message aux candidats (facultatif)'}
          rows={type === 'MOVE' ? 3 : 8}
          maxLength={STATUS_MESSAGE_MAX}
          value={message}
          disabled={busy}
          onChange={(e) => setMessage(e.target.value)}
          hint="Écrivez {prenom} et {offre} : ils sont remplacés pour chaque candidat."
          error={issues.message}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <span className="detail-actions">
        <Button type="submit" loading={busy} disabled={!chosen.length} variant={type === 'REJECT' ? 'danger' : 'primary'}>
          {type === 'REJECT'
            ? `Refuser ${pluralize(chosen.length, 'candidature')}`
            : type === 'MOVE'
              ? `Déplacer ${pluralize(chosen.length, 'candidature')}`
              : type === 'INVITE'
                ? `Inviter ${pluralize(chosen.length, 'personne')}`
                : 'Envoyer'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setResult('dismissed')}>
          Ignorer
        </Button>
      </span>
    </form>
  );
}
