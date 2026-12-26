import { useState, type FormEvent } from 'react';
import { mentoringApi, type MentorProfile, type MentorSession } from '../../api/mentoring';
import { NoCompany } from '../../components/domain/NoCompany';
import { Button, ButtonLink } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Stars } from '../../components/ui/Stars';
import { Alert, EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { formatDateTimeLong, formatDuration, formatScore, isoDay, pluralize } from '../../lib/format';
import { MENTORING_KIND_LABEL, sessionMoment, slotStarts } from '../../lib/mentoring';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';

const DURATIONS = [30, 45, 60];
const MAX_SLOTS_AT_ONCE = 20;

/** FE-MENT-01 — devenir mentor, ouvrir des créneaux et suivre les séances réservées. */
export function MentorPage() {
  useDocumentTitle('Mentorat');
  const company = useMyCompany();
  if (company.loading) return <PageSkeleton />;
  return (
    <div className="page">
      {company.error ? <ErrorState error={company.error} onRetry={company.reload} /> : company.data ? <Mentoring /> : <NoCompany />}
    </div>
  );
}

function Mentoring() {
  const notify = useToast();
  const profile = useAsync(() => mentoringApi.myProfile(), []);
  const [editing, setEditing] = useState(false);
  if (profile.error) return <ErrorState error={profile.error} onRetry={profile.reload} />;
  if (profile.loading && profile.data === undefined) return <SkeletonRows rows={4} />;
  const mentor = profile.data ?? null;
  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mentorat</h1>
          <p className="page-head__text">Donnez un peu de votre temps aux candidats : un conseil ou un entretien blanc, en visio, quand vous le voulez.</p>
        </div>
      </header>
      <div className="split mentor-page">
        <div className="stack">{mentor ? <Sessions /> : <EmptyState title="Vous n’êtes pas encore mentor">Présentez-vous aux candidats, puis ouvrez vos premiers créneaux.</EmptyState>}</div>
        {!mentor || editing ? (
          <ProfileForm
            profile={mentor}
            onCancel={mentor ? () => setEditing(false) : undefined}
            onSaved={(saved) => {
              profile.setData(() => saved);
              setEditing(false);
              notify('Présentation enregistrée.');
            }}
          />
        ) : (
          <section className="panel stack" aria-label="Ma présentation">
            <div>
              <h2 className="panel__title" translate="no">
                {mentor.name}
              </h2>
              <p className="panel__sub" translate="no">
                {mentor.headline}
              </p>
            </div>
            <p>{mentor.active ? <Tag tone="green">Visible des candidats</Tag> : <Tag>En pause</Tag>}</p>
            <p className="muted">
              {mentor.rating !== null && (
                <>
                  <Stars value={mentor.rating} /> <span>{formatScore(mentor.rating)}</span>{' · '}
                </>
              )}
              <span>{pluralize(mentor.sessions, 'séance donnée', 'séances données')}</span>
            </p>
            <p className="prewrap" translate="no">
              {mentor.bio}
            </p>
            <p className="mentor-topics" translate="no">
              {mentor.topics.map((t) => (
                <Tag key={t}>{t}</Tag>
              ))}
            </p>
            <div className="detail-actions">
              <Button variant="ghost" onClick={() => setEditing(true)}>
                Modifier ma présentation
              </Button>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function ProfileForm({ profile, onSaved, onCancel }: { profile: MentorProfile | null; onSaved: (profile: MentorProfile) => void; onCancel?: () => void }) {
  const [form, setForm] = useState({
    headline: profile?.headline ?? '',
    bio: profile?.bio ?? '',
    topics: profile?.topics.join(', ') ?? '',
    active: profile?.active ?? true,
  });
  const { busy, error, setError, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.headline.trim() || !form.bio.trim()) return setError('Écrivez votre métier et votre présentation.');
    const topics = [...new Set(form.topics.split(',').map((t) => t.trim()).filter(Boolean))];
    if (topics.length > 8 || topics.some((t) => t.length > 40)) return setError('8 sujets au plus, de 40 caractères chacun.');
    void run('save', async () => onSaved(await mentoringApi.saveProfile({ headline: form.headline.trim(), bio: form.bio.trim(), topics, active: form.active })));
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <h2 className="panel__title">Ma présentation</h2>
      <TextField
        label="Votre métier en une ligne"
        maxLength={120}
        value={form.headline}
        onChange={(e) => setForm((f) => ({ ...f, headline: e.target.value }))}
      />
      <TextAreaField
        label="Ce que vous pouvez apporter"
        rows={5}
        maxLength={2000}
        value={form.bio}
        onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
      />
      <TextField
        label="Sujets"
        hint="Séparés par des virgules, par exemple : CV, Négociation, Reconversion"
        value={form.topics}
        onChange={(e) => setForm((f) => ({ ...f, topics: e.target.value }))}
      />
      <label className="check">
        <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
        <span>Accepter de nouvelles réservations</span>
      </label>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'save'}>
          {profile ? 'Enregistrer' : 'Devenir mentor'}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
        )}
      </div>
    </form>
  );
}

function Sessions() {
  const notify = useToast();
  const sessions = useAsync(() => mentoringApi.mySessions(), []);
  if (sessions.error) return <ErrorState error={sessions.error} onRetry={sessions.reload} />;
  if (!sessions.data) {
    return (
      <div className="panel">
        <SkeletonRows rows={4} />
      </div>
    );
  }
  const free = sessions.data.filter((s) => !s.kind).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const booked = sessions.data.filter((s) => s.kind);
  const coming = booked.filter((s) => sessionMoment(s) !== 'OVER' && !s.cancelled).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const over = booked.filter((s) => !coming.includes(s));
  const replace = (session: MentorSession) => sessions.setData((all) => (all ?? []).map((s) => (s.id === session.id ? session : s)));
  const removed = (id: string, text: string) => {
    sessions.setData((all) => (all ?? []).filter((s) => s.id !== id || s.kind).map((s) => (s.id === id ? { ...s, cancelled: true } : s)));
    notify(text);
  };

  return (
    <>
      <SlotsForm
        onAdded={(added) => {
          sessions.setData((all) => [...(all ?? []), ...added]);
          notify(added.length > 1 ? `Créneaux ouverts : ${added.length}` : 'Créneau ouvert.');
        }}
      />
      {coming.length > 0 && (
        <section className="stack" aria-labelledby="coming">
          <h2 className="section-title" id="coming">
            Séances à venir
          </h2>
          {coming.map((s) => (
            <SessionCard key={s.id} session={s} onChange={replace} onCancelled={() => removed(s.id, 'Séance annulée. Le candidat est prévenu.')} />
          ))}
        </section>
      )}
      <section className="panel" aria-labelledby="free">
        <h2 className="panel__title" id="free">
          Créneaux libres
        </h2>
        {free.length === 0 ? (
          <p className="muted">Aucun créneau libre. Ouvrez-en pour recevoir des réservations.</p>
        ) : (
          <ul className="mentor-free">
            {free.map((s) => (
              <FreeSlot key={s.id} slot={s} onRemoved={() => removed(s.id, 'Créneau retiré.')} />
            ))}
          </ul>
        )}
      </section>
      {over.length > 0 && (
        <section className="stack" aria-labelledby="over">
          <h2 className="section-title" id="over">
            Séances passées
          </h2>
          {over.map((s) => (
            <SessionCard key={s.id} session={s} onChange={replace} />
          ))}
        </section>
      )}
    </>
  );
}

function SlotsForm({ onAdded }: { onAdded: (added: MentorSession[]) => void }) {
  const [form, setForm] = useState({ day: isoDay(1), from: '17:00', to: '18:00', minutes: '30' });
  const { busy, error, setError, run } = useAction();
  const starts = slotStarts(form.day, form.from, form.to, Number(form.minutes));
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!starts.length) return setError('Aucun créneau ne tient entre ces deux heures.');
    if (starts.length > MAX_SLOTS_AT_ONCE) return setError(`${MAX_SLOTS_AT_ONCE} créneaux à la fois au plus.`);
    if (Date.parse(starts[0]) <= Date.now()) return setError('Choisissez une date à venir.');
    void run('add', async () => onAdded(await mentoringApi.addSlots(starts, Number(form.minutes))));
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <h2 className="panel__title">Ouvrir des créneaux</h2>
      <div className="campaign-form__row">
        <TextField label="Jour" type="date" min={isoDay()} {...field('day')} />
        <TextField label="De" type="time" {...field('from')} />
        <TextField label="À" type="time" {...field('to')} />
        <SelectField label="Durée d’une séance" {...field('minutes')} options={DURATIONS.map((d) => ({ value: String(d), label: formatDuration(d) }))} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'add'}>
          Ouvrir ces créneaux
        </Button>
        <span className="muted">{pluralize(starts.length, 'séance possible', 'séances possibles')}</span>
      </div>
    </form>
  );
}

function FreeSlot({ slot, onRemoved }: { slot: MentorSession; onRemoved: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <li>
      <span>{`${formatDateTimeLong(slot.startsAt)} · ${formatDuration(slot.durationMinutes)}`}</span>
      <Button
        variant="quiet"
        aria-label={`Retirer le créneau du ${formatDateTimeLong(slot.startsAt)}`}
        loading={busy === 'remove'}
        onClick={() =>
          void run('remove', async () => {
            await mentoringApi.cancel(slot.id);
            onRemoved();
          })
        }
      >
        Retirer
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </li>
  );
}

function SessionCard({ session, onChange, onCancelled }: { session: MentorSession; onChange: (session: MentorSession) => void; onCancelled?: () => void }) {
  const { busy, error, run } = useAction();
  const [writing, setWriting] = useState(false);
  const [feedback, setFeedback] = useState(session.feedback ?? '');
  const started = Date.parse(session.startsAt) <= Date.now();

  function cancel() {
    if (!window.confirm('Annuler cette séance ? Le candidat sera prévenu.')) return;
    void run('cancel', async () => {
      await mentoringApi.cancel(session.id);
      onCancelled?.();
    });
  }

  return (
    <article className="panel stack" aria-labelledby={`session-${session.id}`}>
      <div>
        <h3 className="panel__title" id={`session-${session.id}`}>
          <span translate="no">{session.candidateName ?? 'Candidat'}</span> <Tag tone="blue">{session.kind && MENTORING_KIND_LABEL[session.kind]}</Tag>{' '}
          {session.cancelled && <Tag tone="red">Annulée</Tag>}
        </h3>
        <p className="panel__sub">
          {formatDateTimeLong(session.startsAt)} · {formatDuration(session.durationMinutes)}
        </p>
      </div>
      <p className="prewrap" translate="no">
        {session.goal}
      </p>
      {session.rating && (
        <p>
          <Stars value={session.rating} /> <span translate="no">{session.ratingComment}</span>
        </p>
      )}
      {session.feedback && !writing && (
        <div>
          <h4 className="detail-sub">Vos conseils</h4>
          <p className="prewrap" translate="no">
            {session.feedback}
          </p>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {writing ? (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void run('feedback', async () => {
              onChange(await mentoringApi.giveFeedback(session.id, feedback));
              setWriting(false);
            });
          }}
        >
          <TextAreaField label="Vos conseils au candidat" rows={5} maxLength={3000} required value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <div className="detail-actions">
            <Button type="submit" loading={busy === 'feedback'} disabled={!feedback.trim()}>
              Envoyer les conseils
            </Button>
            <Button variant="ghost" onClick={() => setWriting(false)}>
              Annuler
            </Button>
          </div>
        </form>
      ) : (
        !session.cancelled && (
          <div className="detail-actions">
            {sessionMoment(session) === 'OPEN' && <ButtonLink to={`/mentoring/${session.id}`}>Entrer dans la salle</ButtonLink>}
            {started ? (
              <Button variant="ghost" onClick={() => setWriting(true)}>
                {session.feedback ? 'Modifier mes conseils' : 'Écrire mes conseils'}
              </Button>
            ) : (
              <Button variant="ghost" loading={busy === 'cancel'} onClick={cancel}>
                Annuler la séance
              </Button>
            )}
          </div>
        )
      )}
    </article>
  );
}
