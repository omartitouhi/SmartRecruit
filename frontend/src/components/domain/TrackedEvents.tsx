import { useState, type FormEvent } from 'react';
import { trackerApi, type Tracked, type TrackedEvent, type TrackedEventInput, type TrackedEventType } from '../../api/tracker';
import { downloadBlob } from '../../lib/download';
import { toUiError } from '../../lib/errors';
import { formatDateTimeLong, formatDuration } from '../../lib/format';
import { buildIcs } from '../../lib/ics';
import { aboutOf, EVENT_TYPE, isWebAddress, REMINDERS, toLocalInput } from '../../lib/tracker';
import { Button } from '../ui/Button';
import { SelectField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';

const TYPES = (Object.keys(EVENT_TYPE) as TrackedEventType[]).map((value) => ({ value, label: EVENT_TYPE[value].label }));
const DURATIONS = [15, 30, 45, 60, 90, 120, 180];

/** Demain à 9 h. */
function tomorrow() {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date.toISOString();
}

/** FE-TRACK-03 : entretiens, relances et autres dates d'une offre ; elles s'affichent dans le calendrier. */
export function TrackedEvents({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const [form, setForm] = useState<{ id: string | null; event: TrackedEventInput } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, work: () => Promise<Tracked>) {
    setBusy(key);
    setError(null);
    try {
      onChange(await work());
      setForm(null);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function download(event: TrackedEvent) {
    const ics = buildIcs({ uid: `tracked-${event.id}`, ...event, summary: event.title, description: aboutOf(tracked) });
    downloadBlob(`rendez-vous-${event.id}.ics`, new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  }

  return (
    <section className="panel" aria-labelledby="tracked-events">
      <div className="panel__head">
        <h2 className="panel__title" id="tracked-events">
          Mes dates
        </h2>
        {!form && (
          <Button
            variant="quiet"
            onClick={() => setForm({ id: null, event: { type: 'INTERVIEW', title: EVENT_TYPE.INTERVIEW.title, startsAt: tomorrow(), durationMinutes: 60, location: null, remindBefore: EVENT_TYPE.INTERVIEW.remindBefore } })}
          >
            Ajouter une date
          </Button>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {form && (
        <EventForm
          initial={form.event}
          saving={busy === 'save'}
          onCancel={() => setForm(null)}
          onSubmit={(event) => void run('save', () => (form.id ? trackerApi.editEvent(tracked.id, form.id, event) : trackerApi.addEvent(tracked.id, event)))}
        />
      )}
      {tracked.events.length === 0 && !form && <p className="muted">Ajoutez un entretien ou une relance pour les retrouver dans votre calendrier.</p>}
      {tracked.events.length > 0 && (
        <ul className="tracked-items">
          {tracked.events.map((event) => (
            <li key={event.id}>
              <p className="tracked-event__title">{event.title}</p>
              <p className="muted">
                <span>{formatDateTimeLong(event.startsAt)}</span> · <span>{formatDuration(event.durationMinutes)}</span>
              </p>
              {event.location && (
                <p className="tracked-event__place">
                  {isWebAddress(event.location) ? (
                    <a href={event.location} target="_blank" rel="noreferrer noopener">
                      {event.location}
                    </a>
                  ) : (
                    event.location
                  )}
                </p>
              )}
              <div className="tracked-items__foot">
                <Button variant="quiet" disabled={busy !== null} aria-label={`Modifier ${event.title}`} onClick={() => setForm({ id: event.id, event })}>
                  Modifier
                </Button>
                <Button variant="quiet" onClick={() => download(event)} aria-label={`Ajouter ${event.title} à mon agenda`}>
                  Agenda (.ics)
                </Button>
                <Button
                  variant="quiet"
                  loading={busy === event.id}
                  disabled={busy !== null}
                  aria-label={`Supprimer ${event.title}`}
                  onClick={() => {
                    if (window.confirm(`Supprimer « ${event.title} » ?`)) void run(event.id, () => trackerApi.deleteEvent(tracked.id, event.id));
                  }}
                >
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

function EventForm({ initial, saving, onSubmit, onCancel }: {
  initial: TrackedEventInput;
  saving: boolean;
  onSubmit: (event: TrackedEventInput) => void;
  onCancel: () => void;
}) {
  const [type, setType] = useState(initial.type);
  const [title, setTitle] = useState(initial.title);
  const [when, setWhen] = useState(toLocalInput(initial.startsAt));
  const [duration, setDuration] = useState(initial.durationMinutes);
  const [location, setLocation] = useState(initial.location ?? '');
  const [remind, setRemind] = useState(initial.remindBefore === null ? '' : String(initial.remindBefore));
  const [problems, setProblems] = useState<{ title?: string; when?: string }>({});

  const late = remind !== '' && when !== '' && new Date(when).getTime() - Number(remind) * 60_000 < new Date().getTime();

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = { title: title.trim() ? undefined : 'Donnez un titre à cette date.', when: when ? undefined : 'Indiquez le jour et l’heure.' };
    setProblems(found);
    if (found.title || found.when) return;
    onSubmit({ type, title: title.trim(), startsAt: new Date(when).toISOString(), durationMinutes: duration, location: location.trim() || null,
      remindBefore: remind ? Number(remind) : null });
  }

  return (
    <form className="form tracked-event__form" onSubmit={submit} noValidate>
      <SelectField
        label="Type"
        options={TYPES}
        value={type}
        onChange={(e) => {
          const next = e.target.value as TrackedEventType;
          // A title the candidate wrote is kept.
          if (!title.trim() || title === EVENT_TYPE[type].title) setTitle(EVENT_TYPE[next].title);
          if (remind === String(EVENT_TYPE[type].remindBefore)) setRemind(String(EVENT_TYPE[next].remindBefore));
          setType(next);
        }}
      />
      <TextField label="Titre" maxLength={200} value={title} error={problems.title} onChange={(e) => setTitle(e.target.value)} />
      <TextField label="Jour et heure" type="datetime-local" value={when} error={problems.when} onChange={(e) => setWhen(e.target.value)} />
      <SelectField
        label="Durée"
        options={[...new Set([...DURATIONS, initial.durationMinutes])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: formatDuration(m) }))}
        value={String(duration)}
        onChange={(e) => setDuration(Number(e.target.value))}
      />
      <SelectField label="Rappel" hint={late ? 'Ce moment est déjà passé : choisissez un rappel plus proche.' : 'Dans l’application et par e-mail.'}
        options={REMINDERS} value={remind} onChange={(e) => setRemind(e.target.value)} />
      <TextField label="Lieu ou lien de l’appel" maxLength={500} value={location} onChange={(e) => setLocation(e.target.value)} />
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer la date
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
