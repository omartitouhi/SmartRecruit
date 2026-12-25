import { useState, type FormEvent } from 'react';
import { applicationsApi } from '../../api/applications';
import { messagesApi } from '../../api/messages';
import { toUiError } from '../../lib/errors';
import { STATUS_MESSAGE_MAX } from '../../lib/interview';
import { fillTemplate } from '../../lib/messageTemplate';
import { pluralize } from '../../lib/format';
import { BULK_MAX, type Place } from '../../lib/pipeline';
import { REJECTION_OPTIONS } from '../../lib/rejection';
import type { Application, RejectionReason } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';
import type { InviteToFirstInterview } from './FirstInterviewPanel';
import { TemplatePicker } from './TemplatePicker';

export interface BulkRow {
  application: Application;
  /** Nom affiché, « Candidat n°… » tant que l'identité est masquée. */
  name: string;
  /** null tant que l'identité est masquée ou si le profil n'est pas disponible. */
  firstName: string | null;
}

const MESSAGE = 'MESSAGE';
const FIRST_INTERVIEW = 'FIRST_INTERVIEW';
/** Le modèle garde ses variables : elles sont remplacées pour chaque candidat. */
const KEEP_VARIABLES = { prenom: '{prenom}', offre: '{offre}' };

/** BE-PIPE-05 — déplacer, refuser ou contacter les candidatures cochées ; chacune réussit ou échoue pour son compte. */
export function BulkActions({ rows, places, jobTitle, onMoved, onInvite, onClear }: {
  rows: BulkRow[];
  places: Place[];
  jobTitle: string;
  onMoved: (updated: Application[]) => void;
  /** Invite au premier entretien (BE-AIINT-02) ; absent si l'offre n'en a pas. */
  onInvite?: InviteToFirstInterview;
  /** Retire de la sélection les candidatures traitées. */
  onClear: (applicationIds: string[]) => void;
}) {
  const notify = useToast();
  const [action, setAction] = useState('');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState<RejectionReason | ''>('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<{ id: string; name: string; error: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const place = places.find((p) => p.id === action);
  const refusing = place?.status === 'REJECTED';
  const writing = action === MESSAGE;
  const inviting = action === FIRST_INTERVIEW;
  const tooMany = rows.length > BULK_MAX;

  function close() {
    setAction('');
    setMessage('');
    setReason('');
    setIssues({});
    setError(null);
  }

  async function move(to: Place) {
    const result = await applicationsApi.bulkMove({
      applicationIds: rows.map((r) => r.application.id),
      status: to.status,
      ...(to.stageId ? { stageId: to.stageId } : {}),
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(refusing && reason ? { rejectionReason: reason } : {}),
    });
    onMoved(result.updated);
    return { done: result.updated.map((a) => a.id), failed: result.failed.map((f) => ({ id: f.applicationId, error: f.error })) };
  }

  /** One message per conversation, one after the other: the candidates can answer it. */
  async function write() {
    const done: string[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const { application, firstName } of rows) {
      try {
        await messagesApi.send(application.id, fillTemplate(message.trim(), { prenom: firstName, offre: jobTitle }));
        done.push(application.id);
      } catch (err) {
        failed.push({ id: application.id, error: toUiError(err).message });
      }
    }
    return { done, failed };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (refusing && !reason) found.reason = 'Choisissez un motif : le candidat saura quoi améliorer.';
    if (writing && !message.trim()) found.message = 'Écrivez le message à envoyer.';
    setIssues(found);
    if (Object.keys(found).length || (!place && !writing && !inviting)) return;
    setBusy(true);
    setError(null);
    setFailures([]);
    try {
      const { done, failed } = place ? await move(place) : inviting ? await onInvite!(rows.map((r) => r.application.id)) : await write();
      setFailures(failed.map((f) => ({ ...f, name: rows.find((r) => r.application.id === f.id)?.name ?? '' })));
      if (done.length) {
        notify(
          place
            ? `${pluralize(done.length, 'candidature')} : passage à « ${place.label} » enregistré.`
            : inviting
              ? `${pluralize(done.length, 'candidat')} : invitation envoyée.`
              : `${pluralize(done.length, 'message')} : envoi terminé.`,
        );
      }
      close();
      onClear(done);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (!rows.length && !failures.length) return null;
  return (
    <section className="panel bulk" aria-label="Actions sur la sélection">
      {failures.length > 0 && (
        <Alert tone="warning" title="Certaines candidatures n’ont pas été traitées">
          <ul className="bulk__failures">
            {failures.map((f) => (
              <li key={f.id}>
                <span className="cell-strong">{f.name}</span> : {f.error}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {rows.length > 0 && (
        <form className="bulk__form" onSubmit={submit} noValidate>
          <div className="bulk__head">
            <p className="cell-strong" role="status">
              {pluralize(rows.length, 'candidature')} dans la sélection
            </p>
            <Button variant="quiet" disabled={busy} onClick={() => onClear(rows.map((r) => r.application.id))}>
              Tout désélectionner
            </Button>
          </div>
          {tooMany ? (
            <Alert tone="warning">Réduisez la sélection : 100 candidatures au plus à la fois.</Alert>
          ) : (
            <SelectField
              label="Action"
              placeholder="Choisir une action"
              value={action}
              disabled={busy}
              onChange={(e) => {
                setAction(e.target.value);
                setIssues({});
                setError(null);
              }}
              options={[
                ...places.filter((p) => p.status !== 'RECEIVED').map((p) => ({ value: p.id, label: p.stageId ? p.action : `Passer à « ${p.label} »` })),
                { value: MESSAGE, label: 'Envoyer un message' },
                ...(onInvite ? [{ value: FIRST_INTERVIEW, label: 'Inviter au premier entretien' }] : []),
              ]}
            />
          )}
          {(place || writing) && !tooMany && (
            <>
              {refusing && (
                <SelectField
                  label="Motif du refus"
                  placeholder="Choisir un motif"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value as RejectionReason | '');
                    setIssues((i) => ({ ...i, reason: '' }));
                  }}
                  options={REJECTION_OPTIONS}
                  error={issues.reason}
                />
              )}
              <TemplatePicker values={KEEP_VARIABLES} onPick={setMessage} />
              <TextAreaField
                label={writing ? 'Message aux candidats' : 'Message aux candidats (facultatif)'}
                rows={4}
                maxLength={STATUS_MESSAGE_MAX}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setIssues((i) => ({ ...i, message: '' }));
                }}
                hint="Écrivez {prenom} et {offre} : ils sont remplacés pour chaque candidat."
                error={issues.message}
              />
              <span className="detail-actions">
                <Button type="submit" loading={busy} variant={refusing ? 'danger' : 'primary'}>
                  {writing ? 'Envoyer' : refusing ? `Refuser ${pluralize(rows.length, 'candidature')}` : `Déplacer ${pluralize(rows.length, 'candidature')}`}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={close}>
                  Annuler
                </Button>
              </span>
            </>
          )}
          {inviting && !tooMany && (
            <span className="detail-actions">
              <Button type="submit" loading={busy}>
                {`Inviter ${pluralize(rows.length, 'candidat')}`}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={close}>
                Annuler
              </Button>
            </span>
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </form>
      )}
    </section>
  );
}
