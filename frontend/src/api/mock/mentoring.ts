import { HttpError } from '../../lib/errors';
import type { Mentor, MentoringApi, MentoringBooking, MentoringKind, MentorProfile, MentorSession } from '../mentoring';
import { mockRoomCallApi, roomHours } from './interviewRoom';
import type { StoredMentor, StoredSession } from './seed';
import { clone, db, delay, findProfile, now, recruiterCompany, requireRole, save, uuid } from './store';

const MAX_UPCOMING = 3;
const mentors = () => (db.mentors ??= []);
const sessions = () => (db.mentoringSessions ??= []);

const start = (s: Pick<StoredSession, 'startsAt'>) => Date.parse(s.startsAt);
const end = (s: Pick<StoredSession, 'startsAt' | 'durationMinutes'>) => start(s) + s.durationMinutes * 60_000;
const overlaps = (a: Pick<StoredSession, 'startsAt' | 'durationMinutes'>, b: Pick<StoredSession, 'startsAt' | 'durationMinutes'>) =>
  start(a) < end(b) && start(b) < end(a);
const latestFirst = (a: StoredSession, b: StoredSession) => b.startsAt.localeCompare(a.startsAt);

function mentorName(userId: string) {
  const profile = db.recruiterProfiles.find((p) => p.id === userId);
  return profile ? `${profile.firstName} ${profile.lastName}` : 'Votre mentor';
}

function candidateName(id: string | null) {
  const profile = id ? findProfile(id) : null;
  return profile ? `${profile.firstName} ${profile.lastName}` : null;
}

function present({ userId, ...mentor }: StoredMentor): MentorProfile {
  const held = sessions().filter((s) => s.mentorId === userId && s.candidateId && !s.cancelled && start(s) < Date.now());
  const ratings = held.flatMap((s) => s.rating ?? []);
  return clone({
    ...mentor,
    name: mentorName(userId),
    company: recruiterCompany(userId)?.name ?? null,
    rating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    sessions: held.length,
  });
}

const closing = (s: StoredSession) => new Date(roomHours(s.startsAt, s.durationMinutes).closesAt).toISOString();

function forMentor(stored: StoredSession): MentorSession {
  const { mentorId: _mentor, candidateId, ...s } = stored;
  return clone({ ...s, closesAt: closing(stored), candidateName: candidateName(candidateId) });
}

function forCandidate(stored: StoredSession): MentoringBooking {
  const { mentorId, candidateId: _candidate, ...s } = stored;
  return clone({
    ...s, kind: s.kind as MentoringKind, goal: s.goal ?? '', closesAt: closing(stored),
    mentorName: mentorName(mentorId), company: recruiterCompany(mentorId)?.name ?? null,
  });
}

/** Sessions of a candidate, also in their data export. */
export const bookingsOf = (candidateId: string) =>
  sessions().filter((s) => s.candidateId === candidateId).sort(latestFirst).map(forCandidate);

function release(session: StoredSession) {
  Object.assign(session, { candidateId: null, kind: null, goal: null });
}

/** Account deleted: the coming sessions are given back, the past ones erased. */
export function forgetSessions(candidateId: string) {
  db.mentoringSessions = sessions().filter((s) => s.candidateId !== candidateId || (!s.cancelled && start(s) > Date.now()));
  db.mentoringSessions.filter((s) => s.candidateId === candidateId).forEach(release);
}

function find(id: string, mine: (s: StoredSession) => boolean) {
  const session = sessions().find((s) => s.id === id && mine(s));
  if (!session) throw new HttpError(404, 'Séance introuvable.');
  return session;
}

const ofMentor = (id: string) => {
  const { id: userId } = requireRole('RECRUITER');
  return find(id, (s) => s.mentorId === userId);
};
const ofCandidate = (id: string) => {
  const { id: userId } = requireRole('CANDIDATE');
  return find(id, (s) => s.candidateId === userId);
};

function requireToCome(session: StoredSession) {
  if (start(session) <= Date.now()) throw new HttpError(409, 'Cette séance a déjà commencé.');
}

function requireHeld(session: StoredSession) {
  if (!session.candidateId || session.cancelled || start(session) > Date.now()) throw new HttpError(409, 'Cette séance n’a pas encore eu lieu.');
}

function meeting(id: string) {
  const account = requireRole('CANDIDATE', 'RECRUITER');
  const candidate = account.role === 'CANDIDATE';
  const session = candidate ? ofCandidate(id) : find(id, (s) => s.mentorId === account.id && s.candidateId !== null);
  if (session.cancelled) throw new HttpError(409, 'Cette séance est annulée.');
  return { session, candidate, ...roomHours(session.startsAt, session.durationMinutes) };
}

export const mockMentoringApi: MentoringApi = {
  async myProfile() {
    await delay();
    const { id } = requireRole('RECRUITER');
    const mentor = mentors().find((m) => m.userId === id);
    return mentor ? present(mentor) : null;
  },

  async saveProfile(profile) {
    await delay();
    const { id: userId } = requireRole('RECRUITER');
    if (!recruiterCompany(userId)) throw new HttpError(403, 'Rejoignez d’abord une entreprise.');
    const saved: StoredMentor = { ...clone(profile), userId };
    db.mentors = [...mentors().filter((m) => m.userId !== userId), saved];
    save();
    return present(saved);
  },

  async mySessions() {
    await delay();
    const { id } = requireRole('RECRUITER');
    return sessions()
      .filter((s) => s.mentorId === id && (s.candidateId || start(s) > Date.now()))
      .sort(latestFirst)
      .map(forMentor);
  },

  async addSlots(startsAt, durationMinutes) {
    await delay();
    const { id: mentorId } = requireRole('RECRUITER');
    if (!mentors().some((m) => m.userId === mentorId)) throw new HttpError(409, 'Présentez-vous d’abord aux candidats.');
    if (startsAt.some((s) => s <= now())) throw new HttpError(400, 'Un créneau doit être dans le futur.');
    const added = startsAt.map((s): StoredSession => ({
      id: uuid(), mentorId, startsAt: s, durationMinutes, candidateId: null, kind: null, goal: null, cancelled: false, feedback: null, rating: null, ratingComment: null,
    }));
    const taken = sessions().filter((s) => s.mentorId === mentorId && !s.cancelled);
    if (added.some((slot) => taken.some((s) => overlaps(s, slot)))) throw new HttpError(409, 'Un de ces créneaux en chevauche un autre.');
    sessions().push(...added);
    save();
    return added.map(forMentor);
  },

  async cancel(sessionId) {
    await delay();
    const session = ofMentor(sessionId);
    if (session.candidateId) {
      requireToCome(session);
      session.cancelled = true;
    } else {
      db.mentoringSessions = sessions().filter((s) => s !== session);
    }
    save();
  },

  async giveFeedback(sessionId, feedback) {
    await delay();
    const session = ofMentor(sessionId);
    requireHeld(session);
    session.feedback = feedback.trim();
    save();
    return forMentor(session);
  },

  async mentors() {
    await delay();
    requireRole('CANDIDATE');
    const first = (m: Mentor) => m.slots[0]?.startsAt ?? '9';
    return mentors()
      .filter((m) => m.active)
      .map((m): Mentor => {
        const { active: _active, ...profile } = present(m);
        return {
          ...profile,
          id: m.userId,
          companyId: recruiterCompany(m.userId)?.id ?? '',
          slots: sessions()
            .filter((s) => s.mentorId === m.userId && !s.candidateId && start(s) > Date.now())
            .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
            .map(({ id, startsAt, durationMinutes }) => ({ id, startsAt, durationMinutes })),
        };
      })
      .sort((a, b) => first(a).localeCompare(first(b)));
  },

  async bookings() {
    await delay();
    return bookingsOf(requireRole('CANDIDATE').id);
  },

  async book(slotId, kind, goal) {
    await delay();
    const { id: candidateId } = requireRole('CANDIDATE');
    const slot = find(slotId, () => true);
    if (slot.candidateId || start(slot) <= Date.now()) throw new HttpError(409, 'Ce créneau vient d’être pris. Choisissez-en un autre.');
    const upcoming = sessions().filter((s) => s.candidateId === candidateId && !s.cancelled && end(s) > Date.now());
    if (upcoming.length >= MAX_UPCOMING) throw new HttpError(409, `Vous avez déjà ${MAX_UPCOMING} séances à venir.`);
    if (upcoming.some((s) => overlaps(s, slot))) throw new HttpError(409, 'Vous avez déjà une séance à cette heure.');
    Object.assign(slot, { candidateId, kind, goal: goal.trim() });
    save();
    return forCandidate(slot);
  },

  async giveUp(sessionId) {
    await delay();
    const session = ofCandidate(sessionId);
    if (session.cancelled) throw new HttpError(409, 'Cette séance est déjà annulée.');
    requireToCome(session);
    release(session);
    save();
  },

  async rate(sessionId, rating, comment) {
    await delay();
    const session = ofCandidate(sessionId);
    requireHeld(session);
    Object.assign(session, { rating, ratingComment: comment?.trim() || null });
    save();
    return forCandidate(session);
  },

  async roomInfo(sessionId) {
    await delay();
    const { session, candidate, opensAt, closesAt, open } = meeting(sessionId);
    return {
      id: sessionId,
      kind: session.kind!,
      otherName: candidate ? mentorName(session.mentorId) : candidateName(session.candidateId),
      scheduledAt: session.startsAt,
      durationMinutes: session.durationMinutes,
      opensAt: new Date(opensAt).toISOString(),
      closesAt: new Date(closesAt).toISOString(),
      open,
    };
  },

  room: mockRoomCallApi((sessionId) => {
    const { session, candidate, closesAt, open } = meeting(sessionId);
    return { candidate, closesAt, open, displayName: (candidate ? candidateName(session.candidateId) : mentorName(session.mentorId)) ?? 'Candidat' };
  }),
};
