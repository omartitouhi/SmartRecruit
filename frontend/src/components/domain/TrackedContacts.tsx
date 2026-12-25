import { useState, type FormEvent } from 'react';
import { trackerApi, type Tracked, type TrackedContactInput } from '../../api/tracker';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { TextField } from '../ui/Field';
import { Alert } from '../ui/States';

const EMPTY: TrackedContactInput = { name: '', role: null, email: null, phone: null };

/** FE-TRACK-14 : les personnes à contacter pour une offre. */
export function TrackedContacts({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const [form, setForm] = useState<{ id: string | null; contact: TrackedContactInput } | null>(null);
  const [problems, setProblems] = useState<{ name?: string; email?: string; phone?: string }>({});
  const { busy, error, run } = useAction();

  function open(id: string | null, contact: TrackedContactInput) {
    setProblems({});
    setForm({ id, contact });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const { id, contact } = form!;
    const text = (value: string | null) => value?.trim() || null;
    const clean = { name: contact.name.trim(), role: text(contact.role), email: text(contact.email), phone: text(contact.phone) };
    const found = {
      name: clean.name ? undefined : 'Indiquez le nom de cette personne.',
      email: !clean.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email) ? undefined : 'Écrivez une adresse complète, comme nom@entreprise.tn.',
      phone: !clean.phone || /^[+0-9 ().-]{4,30}$/.test(clean.phone) ? undefined : 'Écrivez le numéro avec des chiffres, comme +216 71 000 000.',
    };
    setProblems(found);
    if (found.name || found.email || found.phone) return;
    void run('save', async () => {
      onChange(await (id ? trackerApi.editContact(tracked.id, id, clean) : trackerApi.addContact(tracked.id, clean)));
      setForm(null);
    });
  }

  const field = (key: keyof TrackedContactInput) => ({
    value: form!.contact[key] ?? '',
    onChange: (e: { target: { value: string } }) => setForm({ ...form!, contact: { ...form!.contact, [key]: e.target.value } }),
  });

  return (
    <section className="panel" aria-labelledby="tracked-contacts">
      <div className="panel__head">
        <h2 className="panel__title" id="tracked-contacts">
          Contacts
        </h2>
        {!form && (
          <Button variant="quiet" onClick={() => open(null, EMPTY)}>
            Ajouter un contact
          </Button>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {form && (
        <form className="form" onSubmit={submit} noValidate>
          <TextField label="Nom" maxLength={120} error={problems.name} {...field('name')} />
          <TextField label="Rôle" maxLength={120} hint="Recruteuse, responsable d’équipe…" {...field('role')} />
          <TextField label="E-mail" type="email" maxLength={254} error={problems.email} {...field('email')} />
          <TextField label="Téléphone" type="tel" maxLength={30} error={problems.phone} {...field('phone')} />
          <div className="detail-actions">
            <Button type="submit" loading={busy === 'save'}>
              Enregistrer le contact
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Annuler
            </Button>
          </div>
        </form>
      )}
      {tracked.contacts.length === 0 && !form && <p className="muted">Gardez ici la personne qui vous a contacté, avec son numéro et son adresse.</p>}
      {tracked.contacts.length > 0 && (
        <ul className="tracked-items">
          {tracked.contacts.map((c) => (
            <li key={c.id} translate="no">
              <p className="tracked-event__title">{c.name}</p>
              {c.role && <p className="muted">{c.role}</p>}
              {c.email && (
                <p className="tracked-event__place">
                  <a href={`mailto:${encodeURIComponent(c.email)}`}>{c.email}</a>
                </p>
              )}
              {c.phone && (
                <p>
                  <a href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>{c.phone}</a>
                </p>
              )}
              <div className="tracked-items__foot" translate="yes">
                <Button variant="quiet" disabled={busy !== null} aria-label={`Modifier ${c.name}`}
                  onClick={() => open(c.id, { name: c.name, role: c.role, email: c.email, phone: c.phone })}>
                  Modifier
                </Button>
                <Button variant="quiet" loading={busy === c.id} disabled={busy !== null} aria-label={`Supprimer ${c.name}`}
                  onClick={() => {
                    if (window.confirm(`Supprimer « ${c.name} » ?`)) void run(c.id, async () => onChange(await trackerApi.deleteContact(tracked.id, c.id)));
                  }}>
                  Supprimer
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
