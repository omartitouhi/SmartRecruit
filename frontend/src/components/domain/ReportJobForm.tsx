import { useState, type FormEvent } from 'react';
import { supportApi } from '../../api/support';
import { toUiError } from '../../lib/errors';
import { REPORT_REASON_LABEL } from '../../lib/format';
import type { ReportReason } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';

/** FE-ADMIN-04 : « Signaler » une offre, avec un motif ; confirmation sur place. */
export function ReportJobForm({ jobId }: { jobId: string }) {
  const [state, setState] = useState<'closed' | 'open' | 'sending' | 'sent'>('closed');
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!reason) {
      setError('Choisissez un motif.');
      return;
    }
    setState('sending');
    setError(null);
    try {
      await supportApi.reportJob(jobId, reason, comment);
      setState('sent');
    } catch (err) {
      setError(toUiError(err).message);
      setState('open');
    }
  }

  if (state === 'sent') return <Alert tone="success">Merci, votre signalement est transmis à notre équipe.</Alert>;
  if (state === 'closed') {
    return (
      <Button variant="quiet" onClick={() => setState('open')}>
        Signaler cette offre
      </Button>
    );
  }
  return (
    <form className="panel form" onSubmit={send} noValidate aria-label="Signaler cette offre">
      <SelectField
        label="Motif"
        placeholder="Choisir"
        value={reason}
        onChange={(e) => setReason(e.target.value as ReportReason | '')}
        options={Object.entries(REPORT_REASON_LABEL).map(([value, label]) => ({ value, label }))}
        autoFocus
      />
      <TextAreaField label="Précisions" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} hint="Facultatif. L’entreprise ne saura pas qui a signalé." />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={state === 'sending'}>
          Envoyer le signalement
        </Button>
        <Button variant="ghost" disabled={state === 'sending'} onClick={() => (setState('closed'), setError(null))}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
