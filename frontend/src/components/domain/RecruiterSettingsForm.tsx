import { useState, type FormEvent } from 'react';
import { recruitersApi } from '../../api/recruiters';
import { toUiError } from '../../lib/errors';
import { useAsync } from '../../lib/useAsync';
import { RECRUITER_EVENTS, type RecruiterEvent, type RecruiterSettings } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField, TextField } from '../ui/Field';
import { Alert, ErrorState, SkeletonRows } from '../ui/States';
import { useToast } from '../ui/toast';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const EVENT_LABEL: Record<RecruiterEvent, string> = {
  APPLICATION_RECEIVED: 'Nouvelle candidature',
  INTERVIEW_CONFIRMED: 'Entretien confirmé par le candidat',
  JOB_EXPIRING: 'Offre bientôt clôturée',
  JOB_APPROVAL: 'Validation d’une offre',
  MESSAGE_RECEIVED: 'Message d’un candidat',
};
const ZONES = ['Africa/Tunis', 'Africa/Algiers', 'Africa/Casablanca', 'Europe/Paris', 'UTC'];
const MAX_SLOTS = 21;

/** FE-COMP-09, FE-COMP-10 : signature, disponibilités d'entretien et notifications du recruteur. */
export function RecruiterSettingsForm() {
  const settings = useAsync(() => recruitersApi.getSettings(), []);
  return (
    <section className="panel" aria-labelledby="settings-title" style={{ marginTop: 'var(--space-5)' }}>
      <h2 className="panel__title" id="settings-title">
        Mes réglages
      </h2>
      {settings.error ? (
        <ErrorState error={settings.error} onRetry={settings.reload} />
      ) : !settings.data ? (
        <SkeletonRows rows={4} />
      ) : (
        <SettingsForm initial={settings.data} />
      )}
    </section>
  );
}

function SettingsForm({ initial }: { initial: RecruiterSettings }) {
  const notify = useToast();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<RecruiterSettings>) => setForm((f) => ({ ...f, ...patch }));
  const setSlot = (index: number, patch: Partial<RecruiterSettings['availability'][number]>) =>
    set({ availability: form.availability.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const toggle = (channel: 'mutedInApp' | 'mutedEmail', event: RecruiterEvent, on: boolean) =>
    set({ [channel]: on ? form[channel].filter((e) => e !== event) : [...form[channel], event] });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (form.availability.some((s) => !s.start || !s.end || s.start >= s.end)) {
      setError('Chaque plage doit finir après son début.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      setForm(await recruitersApi.saveSettings(form));
      notify('Réglages enregistrés.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={save} noValidate aria-label="Réglages du recruteur">
      <TextAreaField
        label="Signature"
        rows={3}
        maxLength={500}
        value={form.signature ?? ''}
        onChange={(e) => set({ signature: e.target.value })}
        hint="Ajoutée à la fin de vos messages aux candidats."
      />

      <fieldset className="fieldset">
        <legend className="field__label">Disponibilités pour les entretiens</legend>
        {form.availability.map((slot, i) => (
          <div key={i} className="form-row settings-slot">
            <SelectField label="Jour" value={String(slot.day)} onChange={(e) => setSlot(i, { day: Number(e.target.value) })} options={DAYS.map((label, d) => ({ value: String(d + 1), label }))} />
            <TextField label="De" type="time" value={slot.start} onChange={(e) => setSlot(i, { start: e.target.value })} />
            <TextField label="À" type="time" value={slot.end} onChange={(e) => setSlot(i, { end: e.target.value })} />
            <Button variant="quiet" onClick={() => set({ availability: form.availability.filter((_, at) => at !== i) })} aria-label={`Retirer la plage ${i + 1}`}>
              Retirer
            </Button>
          </div>
        ))}
        {form.availability.length < MAX_SLOTS && (
          <span>
            <Button
              variant="ghost"
              onClick={() => {
                const last = form.availability.at(-1);
                set({ availability: [...form.availability, { day: last ? (last.day % 7) + 1 : 1, start: last?.start ?? '09:00', end: last?.end ?? '12:00' }] });
              }}
            >
              Ajouter une plage
            </Button>
          </span>
        )}
        <p className="field__hint">Elles servent à vous suggérer des créneaux quand vous proposez un entretien.</p>
      </fieldset>

      <div className="form-row">
        <SelectField
          label="Fuseau horaire"
          value={form.timeZone}
          onChange={(e) => set({ timeZone: e.target.value })}
          options={[...new Set([...ZONES, form.timeZone])].map((z) => ({ value: z, label: z.replace('_', ' ') }))}
        />
        <SelectField
          label="Langue des emails"
          value={form.language}
          onChange={(e) => set({ language: e.target.value as RecruiterSettings['language'] })}
          options={[
            { value: 'fr', label: 'Français' },
            { value: 'en', label: 'Anglais' },
          ]}
          hint="Les emails sont en français pour le moment."
        />
      </div>

      <table className="table">
        <caption className="field__label">Notifications</caption>
        <thead>
          <tr>
            <th>Me prévenir</th>
            <th>Application</th>
            <th>Email</th>
          </tr>
        </thead>
        <tbody>
          {RECRUITER_EVENTS.map((event) => (
            <tr key={event}>
              <td>{EVENT_LABEL[event]}</td>
              {(['mutedInApp', 'mutedEmail'] as const).map((channel) => (
                <td key={channel}>
                  {event === 'MESSAGE_RECEIVED' && channel === 'mutedEmail' ? (
                    <span className="muted">Jamais</span>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`${EVENT_LABEL[event]}, ${channel === 'mutedEmail' ? 'par email' : 'dans l’application'}`}
                      checked={!form[channel].includes(event)}
                      onChange={(e) => toggle(channel, event, e.target.checked)}
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer mes réglages
        </Button>
      </div>
    </form>
  );
}
