import { useState, type FormEvent } from 'react';
import { eventsApi } from '../../api/events';
import { jobsApi } from '../../api/jobs';
import { NoCompany } from '../../components/domain/NoCompany';
import { Button } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { formatDateTime, formatDateTimeLong, pluralize } from '../../lib/format';
import { isoToLocalInput, localInputToIso } from '../../lib/interview';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';
import type { RecruitmentEvent } from '../../types';

/** FE-EVT-01 : événements de l'entreprise, inscrits et liste d'attente. */
export function RecruiterEventsPage() {
  useDocumentTitle('Événements');
  const company = useMyCompany();
  if (company.loading) return <PageSkeleton />;
  return (
    <div className="page page--doc">
      {company.error ? <ErrorState error={company.error} onRetry={company.reload} /> : company.data ? <Events /> : <NoCompany />}
    </div>
  );
}

function Events() {
  const notify = useToast();
  const events = useAsync(() => eventsApi.ofCompany(), []);
  /** `null` : pas de formulaire ; `'new'` : création. */
  const [editing, setEditing] = useState<RecruitmentEvent | 'new' | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const store = (event: RecruitmentEvent) =>
    events.setData((list) => [...(list ?? []).filter((e) => e.id !== event.id), event].sort((a, b) => b.startsAt.localeCompare(a.startsAt)));

  async function cancel(event: RecruitmentEvent) {
    if (!window.confirm(`Annuler « ${event.title} » ? Les inscrits seront prévenus.`)) return;
    setBusy(event.id);
    setError(null);
    try {
      store(await eventsApi.cancel(event.id));
      notify('Événement annulé.');
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Événements</h1>
          <p className="page-head__text">Rencontrez vos candidats lors d’un job dating, sur place ou en ligne.</p>
        </div>
        {!editing && <Button onClick={() => setEditing('new')}>Créer un événement</Button>}
      </header>
      <div className="stack stack--lg">
        {editing && (
          <EventForm
            key={editing === 'new' ? 'new' : editing.id}
            event={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={(event) => {
              store(event);
              setEditing(null);
              notify('Événement enregistré.');
            }}
          />
        )}
        {error && <Alert tone="error">{error}</Alert>}
        {events.error ? (
          <ErrorState error={events.error} onRetry={events.reload} />
        ) : !events.data ? (
          <SkeletonRows rows={3} />
        ) : events.data.length === 0 ? (
          !editing && <EmptyState title="Aucun événement">Créez le premier : les candidats pourront s’y inscrire.</EmptyState>
        ) : (
          events.data.map((e) => {
            const past = new Date(e.startsAt).getTime() <= Date.now();
            return (
              <article key={e.id} className="panel" aria-labelledby={`event-${e.id}`}>
                <h2 className="panel__title" id={`event-${e.id}`}>
                  {e.title} {e.cancelled ? <Tag tone="red">Annulé</Tag> : past && <Tag tone="grey">Passé</Tag>}
                </h2>
                <p className="panel__sub">
                  {formatDateTimeLong(e.startsAt)} · {[e.location, e.online && 'En ligne'].filter(Boolean).join(' · ')}
                </p>
                <p>
                  {e.registered} / {pluralize(e.capacity, 'place')}
                  {e.waiting > 0 && ` · ${e.waiting} en liste d’attente`}
                </p>
                <div className="detail-actions">
                  <Button variant="ghost" aria-expanded={opened === e.id} aria-describedby={`event-${e.id}`} onClick={() => setOpened(opened === e.id ? null : e.id)}>
                    {opened === e.id ? 'Masquer les inscrits' : 'Voir les inscrits'}
                  </Button>
                  {!e.cancelled && !past && (
                    <>
                      <Button variant="quiet" aria-describedby={`event-${e.id}`} onClick={() => setEditing(e)}>
                        Modifier
                      </Button>
                      <Button variant="quiet" aria-describedby={`event-${e.id}`} loading={busy === e.id} disabled={busy !== null} onClick={() => cancel(e)}>
                        Annuler l’événement
                      </Button>
                    </>
                  )}
                </div>
                {opened === e.id && <Registrations eventId={e.id} />}
              </article>
            );
          })
        )}
      </div>
    </>
  );
}

function Registrations({ eventId }: { eventId: string }) {
  const list = useAsync(() => eventsApi.registrations(eventId), [eventId]);
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data) return <SkeletonRows rows={2} />;
  if (!list.data.length) return <p className="muted">Personne n’est encore inscrit.</p>;
  return (
    <ol className="member-list">
      {list.data.map((r, i) => (
        <li key={r.candidateId ?? i} className="member">
          <span className="member__who">
            <span className="cell-strong">{r.anonymous ? 'Candidat anonyme' : (r.candidateName ?? 'Compte supprimé')}</span>
            <span className="muted">Inscription le {formatDateTime(r.registeredAt)}</span>
          </span>
          <Tag tone={r.place === 'REGISTERED' ? 'green' : 'yellow'}>{r.place === 'REGISTERED' ? 'Inscrit·e' : 'Liste d’attente'}</Tag>
        </li>
      ))}
    </ol>
  );
}

function EventForm({ event, onSaved, onCancel }: { event: RecruitmentEvent | null; onSaved: (e: RecruitmentEvent) => void; onCancel: () => void }) {
  const jobs = useAsync(() => jobsApi.search({ companyId: 'me', size: 50 }), []);
  const [form, setForm] = useState({
    title: event?.title ?? '',
    description: event?.description ?? '',
    startsAt: event ? isoToLocalInput(event.startsAt) : '',
    location: event?.location ?? '',
    onlineUrl: event?.onlineUrl ?? '',
    capacity: String(event?.capacity ?? 30),
    jobIds: event?.jobIds ?? [],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    const capacity = Number(form.capacity);
    if (!form.title.trim()) found.title = 'Donnez un titre à l’événement.';
    if (!form.startsAt || new Date(form.startsAt).getTime() <= Date.now()) found.startsAt = 'Choisissez une date et une heure à venir.';
    if (!form.location.trim() && !form.onlineUrl.trim()) found.location = 'Indiquez un lieu ou un lien de visioconférence.';
    if (form.onlineUrl.trim() && !/^https:\/\/\S+$/.test(form.onlineUrl.trim())) found.onlineUrl = 'Le lien doit commencer par https://';
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000) found.capacity = 'Entre 1 et 5 000 places.';
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      onSaved(
        await eventsApi.save(event?.id, {
          title: form.title.trim(),
          description: form.description.trim() || null,
          startsAt: localInputToIso(form.startsAt),
          location: form.location.trim() || null,
          onlineUrl: form.onlineUrl.trim() || null,
          capacity,
          jobIds: form.jobIds,
        }),
      );
    } catch (err) {
      const ui = toUiError(err);
      setErrors(ui.fieldErrors);
      setFormError(ui.message);
      setSaving(false);
    }
  }

  const published = (jobs.data?.content ?? []).filter((j) => j.status === 'PUBLISHED' || form.jobIds.includes(j.id));
  return (
    <form className="panel form" onSubmit={onSubmit} noValidate>
      <h2 className="panel__title">{event ? 'Modifier l’événement' : 'Nouvel événement'}</h2>
      <TextField label="Titre" maxLength={150} value={form.title} onChange={(e) => set({ title: e.target.value })} error={errors.title} />
      <TextAreaField label="Description" rows={4} maxLength={3000} value={form.description} onChange={(e) => set({ description: e.target.value })} error={errors.description} />
      <div className="form-row">
        <TextField label="Date et heure" type="datetime-local" value={form.startsAt} onChange={(e) => set({ startsAt: e.target.value })} error={errors.startsAt} />
        <TextField label="Places" type="number" min={1} max={5000} value={form.capacity} onChange={(e) => set({ capacity: e.target.value })} error={errors.capacity} />
      </div>
      <div className="form-row">
        <TextField label="Lieu" maxLength={255} value={form.location} onChange={(e) => set({ location: e.target.value })} error={errors.location} />
        <TextField label="Lien de visioconférence" type="url" placeholder="https://" maxLength={500} value={form.onlineUrl} onChange={(e) => set({ onlineUrl: e.target.value })} hint="Montré aux seules personnes qui ont une place." error={errors.onlineUrl} />
      </div>
      {published.length > 0 && (
        <fieldset>
          <legend className="field__label">Offres présentées</legend>
          {published.map((j) => (
            <label key={j.id} className="check">
              <input
                type="checkbox"
                checked={form.jobIds.includes(j.id)}
                disabled={!form.jobIds.includes(j.id) && form.jobIds.length >= 20}
                onChange={(e) => set({ jobIds: e.target.checked ? [...form.jobIds, j.id] : form.jobIds.filter((id) => id !== j.id) })}
              />{' '}
              {j.title}
            </label>
          ))}
        </fieldset>
      )}
      {formError && <Alert tone="error">{formError}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
