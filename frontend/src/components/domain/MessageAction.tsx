import { useState, type FormEvent } from 'react';
import { toUiError } from '../../lib/errors';
import { OFFER_MESSAGE_MAX } from '../../lib/offers';
import { Button } from '../ui/Button';
import { TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';

/** Un bouton qui demande d'abord un message, puis l'envoie. */
export function MessageAction({ action, label, hint, send, onSend, required = true, danger = false, max = OFFER_MESSAGE_MAX }: {
  action: string;
  label: string;
  hint?: string;
  /** Texte du bouton d'envoi. */
  send: string;
  onSend: (message: string) => Promise<void>;
  required?: boolean;
  danger?: boolean;
  max?: number;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMissing(required && !message.trim());
    if (required && !message.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(message.trim());
      setOpen(false);
      setMessage('');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        {action}
      </Button>
    );
  }
  return (
    <form className="offer-action stack" onSubmit={submit} noValidate aria-label={action}>
      <TextAreaField
        label={label}
        hint={hint}
        rows={3}
        maxLength={max}
        value={message}
        onChange={(e) => {
          setMessage(e.target.value);
          setMissing(false);
        }}
        error={missing ? 'Écrivez un message.' : undefined}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <span className="detail-actions">
        <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>
          {send}
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </span>
    </form>
  );
}
