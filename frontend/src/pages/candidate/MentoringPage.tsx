import { useState, type FormEvent } from 'react';
import { mentoringApi, type Mentor, type MentoringBooking, type MentoringKind, type MentoringSlot } from '../../api/mentoring';
import { RatingField } from '../../components/domain/RatingField';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextAreaField } from '../../components/ui/Field';
import { Stars } from '../../components/ui/Stars';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { formatDate, formatDateTimeLong, formatDuration, formatScore, formatTime, pluralize } from '../../lib/format';
import { byDay, MENTORING_KIND_LABEL, sessionMoment } from '../../lib/mentoring';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const KINDS: Record<MentoringKind, string> = {
  ADVICE: 'CV, orientation, négociation : posez vos questions.',
  MOCK_INTERVIEW: 'Le mentor joue le recruteur, puis vous dit quoi améliorer.',
};

/** FE-MENT-02 — réserver une séance avec un professionnel, y entrer, puis lire ses conseils. */
export function MentoringPage() {
  useDocumentTitle('Mentorat');
  const notify = useToast();
  const mentors = useAsync(() => mentoringApi.mentors(), []);
  const bookings = useAsync(() => mentoringApi.bookings(), []);
  const [topic, setTopic] = useState<string | null>(null);
  const topics = [...new Set((mentors.data ?? []).flatMap((m) => m.topics))].sort((a, b) => a.localeCompare(b));
  const shown = (mentors.data ?? []).filter((m) => !topic || m.topics.includes(topic));

  const store = (booking: MentoringBooking) =>
    bookings.setData((all) => [...(all ?? []).filter((b) => b.id !== booking.id), booking].sort((a, b) => b.startsAt.localeCompare(a.startsAt)));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Mentorat</h1>
          <p className="page-head__text">Des professionnels vous donnent de leur temps, en visio et gratuitement : un conseil, ou un entretien blanc.</p>
        </div>
      </header>
      <div className="stack stack--lg">
        {bookings.error ? (
          <ErrorState error={bookings.error} onRetry={bookings.reload} />
        ) : (
          bookings.data &&
          bookings.data.length > 0 && (
            <section className="stack" aria-labelledby="my-sessions">
              <h2 className="section-title" id="my-sessions">
                Mes séances
              </h2>
              {bookings.data.map((b) => (
                <Session
                  key={b.id}
                  booking={b}
                  onChange={store}
                  onGivenUp={() => {
                    bookings.setData((all) => (all ?? []).filter((other) => other.id !== b.id));
                    mentors.reload();
                    notify('Séance annulée. Le créneau est de nouveau libre.');
                  }}
                />
              ))}
            </section>
          )
        )}
        <section className="stack" aria-labelledby="mentors">
          <h2 className="section-title" id="mentors">
            Trouver un mentor
          </h2>
          {topics.length > 1 && (
            <div className="mentor-topics" role="group" aria-label="Filtrer par sujet">
              {topics.map((t) => (
                <Button key={t} variant={t === topic ? undefined : 'ghost'} aria-pressed={t === topic} onClick={() => setTopic(t === topic ? null : t)}>
                  {t}
                </Button>
              ))}
            </div>
          )}
          {mentors.error ? (
            <ErrorState error={mentors.error} onRetry={mentors.reload} />
          ) : !mentors.data ? (
            <div className="panel">
              <SkeletonRows rows={4} />
            </div>
          ) : shown.length === 0 ? (
            <EmptyState title="Aucun mentor pour le moment">Revenez bientôt : des professionnels ouvrent régulièrement des créneaux.</EmptyState>
          ) : (
            <div className="mentors">
              {shown.map((m) => (
                <MentorCard
                  key={m.id}
                  mentor={m}
                  onBooked={(booking) => {
                    store(booking);
                    mentors.reload();
                    notify('Séance réservée. Votre mentor est prévenu.');
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function MentorCard({ mentor, onBooked }: { mentor: Mentor; onBooked: (booking: MentoringBooking) => void }) {
  const [slot, setSlot] = useState<MentoringSlot | null>(null);
  return (
    <article className="panel stack" aria-labelledby={`mentor-${mentor.id}`}>
      <div>
        <h3 className="panel__title" id={`mentor-${mentor.id}`} translate="no">
          {mentor.name}
        </h3>
        <p className="panel__sub" translate="no">
          {[mentor.headline, mentor.company].filter(Boolean).join(' · ')}
        </p>
        {mentor.sessions > 0 && (
          <p className="muted">
            {mentor.rating !== null && (
              <>
                <Stars value={mentor.rating} /> <span>{formatScore(mentor.rating)}</span>{' · '}
              </>
            )}
            <span>{pluralize(mentor.sessions, 'séance donnée', 'séances données')}</span>
          </p>
        )}
      </div>
      <p className="prewrap" translate="no">
        {mentor.bio}
      </p>
      {mentor.topics.length > 0 && (
        <p className="mentor-topics" translate="no">
          {mentor.topics.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </p>
      )}
      {mentor.slots.length === 0 ? (
        <p className="muted">Pas de créneau libre pour le moment.</p>
      ) : (
        <div className="mentor-slots" role="group" aria-label={`Créneaux de ${mentor.name}`}>
          {byDay(mentor.slots).map(([day, slots]) => (
            <div key={day}>
              <span className="mentor-slots__day">{formatDate(day)}</span>
              <span className="mentor-topics">
                {slots.map((s) => (
                  <Button
                    key={s.id}
                   
                    variant={slot?.id === s.id ? undefined : 'ghost'}
                    aria-pressed={slot?.id === s.id}
                    aria-label={`Choisir le ${formatDateTimeLong(s.startsAt)}`}
                    onClick={() => setSlot(slot?.id === s.id ? null : s)}
                  >
                    {formatTime(s.startsAt)}
                  </Button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
      {slot && (
        <BookingForm
          key={slot.id}
          slot={slot}
          onBooked={(booking) => {
            setSlot(null);
            onBooked(booking);
          }}
        />
      )}
    </article>
  );
}

function BookingForm({ slot, onBooked }: { slot: MentoringSlot; onBooked: (booking: MentoringBooking) => void }) {
  const [kind, setKind] = useState<MentoringKind>('ADVICE');
  const [goal, setGoal] = useState('');
  const { busy, error, setError, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!goal.trim()) return setError('Dites au mentor ce que vous attendez de la séance.');
    void run('book', async () => onBooked(await mentoringApi.book(slot.id, kind, goal)));
  }

  return (
    <form className="form mentor-booking" onSubmit={submit} noValidate>
      <p className="cell-strong">{`${formatDateTimeLong(slot.startsAt)} · ${formatDuration(slot.durationMinutes)}`}</p>
      <fieldset className="fieldset">
        <legend className="field__label">Type de séance</legend>
        <div className="choice-group">
          {(Object.keys(KINDS) as MentoringKind[]).map((k) => (
            <label className="choice" key={k}>
              <input type="radio" name={`kind-${slot.id}`} checked={kind === k} onChange={() => setKind(k)} />
              <span className="choice__title">{MENTORING_KIND_LABEL[k]}</span>
              <span className="choice__text">{KINDS[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <TextAreaField
        label="Ce que vous attendez"
        rows={3}
        maxLength={1000}
        hint="Le mentor verra ce texte et votre nom, pas votre profil ni votre CV."
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'book'}>
          Réserver la séance
        </Button>
      </div>
    </form>
  );
}

function Session({ booking, onChange, onGivenUp }: { booking: MentoringBooking; onChange: (booking: MentoringBooking) => void; onGivenUp: () => void }) {
  const { busy, error, run } = useAction();
  const moment = sessionMoment(booking);
  const started = Date.parse(booking.startsAt) <= Date.now();

  function giveUp() {
    if (!window.confirm('Annuler cette séance ? Votre mentor sera prévenu.')) return;
    void run('give-up', async () => {
      await mentoringApi.giveUp(booking.id);
      onGivenUp();
    });
  }

  return (
    <article className="panel stack" aria-labelledby={`session-${booking.id}`}>
      <div>
        <h3 className="panel__title" id={`session-${booking.id}`}>
          <span>{MENTORING_KIND_LABEL[booking.kind]}</span> {booking.cancelled && <Tag tone="red">Annulée par le mentor</Tag>}
        </h3>
        <p className="panel__sub">
          <time dateTime={booking.startsAt}>{formatDateTimeLong(booking.startsAt)}</time> · {formatDuration(booking.durationMinutes)} ·{' '}
          <span translate="no">{[booking.mentorName, booking.company].filter(Boolean).join(', ')}</span>
        </p>
      </div>
      <p className="prewrap" translate="no">
        {booking.goal}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {!booking.cancelled && moment !== 'OVER' && (
        <div className="detail-actions">
          {moment === 'OPEN' && <ButtonLink to={`/mentoring/${booking.id}`}>Entrer dans la salle</ButtonLink>}
          {!started && (
            <Button variant="ghost" loading={busy === 'give-up'} onClick={giveUp}>
              Annuler la séance
            </Button>
          )}
          {moment === 'COMING' && <span className="muted">La salle ouvre 15 minutes avant.</span>}
        </div>
      )}
      {booking.feedback && (
        <div>
          <h4 className="detail-sub">Les conseils de votre mentor</h4>
          <p className="prewrap" translate="no">
            {booking.feedback}
          </p>
        </div>
      )}
      {!booking.cancelled && moment === 'OVER' && (booking.rating ? <p>{`Votre note : ${booking.rating} sur 5`}</p> : <RateForm booking={booking} onRated={onChange} />)}
    </article>
  );
}

function RateForm({ booking, onRated }: { booking: MentoringBooking; onRated: (booking: MentoringBooking) => void }) {
  const [rating, setRating] = useState<number>();
  const [comment, setComment] = useState('');
  const { busy, error, setError, run } = useAction();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) return setError('Choisissez une note.');
    void run('rate', async () => onRated(await mentoringApi.rate(booking.id, rating, comment || null)));
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <RatingField name={booking.id} label="Cette séance vous a-t-elle aidé·e ?" value={rating} onChange={setRating} />
      <TextAreaField
        label="Un mot pour votre mentor (facultatif)"
        rows={2}
        maxLength={1000}
        hint="Seul votre mentor lira ce mot. Votre note compte dans sa moyenne."
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="detail-actions">
        <Button type="submit" loading={busy === 'rate'}>
          Noter la séance
        </Button>
      </div>
    </form>
  );
}
