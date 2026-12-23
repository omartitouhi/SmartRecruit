import { useState, type FormEvent } from 'react';
import { applicationsApi } from '../../api/applications';
import { toUiError } from '../../lib/errors';
import { Button } from '../ui/Button';
import { TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';
import { useToast } from '../ui/toast';

/** FE-APP-10 : « Coopter » ouvre l'email et le message ; la personne reçoit une invitation à postuler. */
export function ReferralForm({ jobId }: { jobId: string }) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: 'Saisissez un email valide.' });
      return;
    }
    setSending(true);
    try {
      await applicationsApi.refer(jobId, email.trim(), message);
      notify(`Invitation à postuler envoyée à ${email.trim()}.`);
      setOpen(false);
      setEmail('');
      setMessage('');
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.fieldErrors.email ? null : ui.message);
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Coopter
      </Button>
    );
  }
  return (
    <form className="panel form" onSubmit={send} noValidate aria-label="Coopter quelqu’un">
      <TextField label="Email de la personne" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} autoFocus />
      <TextAreaField label="Message" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} hint="Facultatif, ajouté à l’invitation." error={errors.message} />
      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={sending}>
          Envoyer l’invitation
        </Button>
        <Button variant="ghost" disabled={sending} onClick={() => (setOpen(false), setErrors({}), setFormError(null))}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
