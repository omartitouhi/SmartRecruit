import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb } from '../../test/mockDb';
import { mockHttp } from '../../test/http';
import { httpMentoringApi } from '../mentoring';
import { mockMentoringApi as api } from './mentoring';
import { db } from './store';

const profile = { headline: 'Dev', bio: 'Bonjour', topics: ['CV'], active: true };
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const media = { micOn: true, camOn: true, sharing: false };

describe('mentoring, demo mode (BE-MENT-01 to 03)', () => {
  beforeEach(resetDb);

  it('lists the mentors, the soonest slot first, and books one', async () => {
    loginAs(EMAIL.candidate);
    const [first, second] = await api.mentors();
    expect(first.slots[0].startsAt < second.slots[0].startsAt).toBe(true);
    expect(first.rating).toBe(5);
    const booking = await api.book(first.slots[0].id, 'MOCK_INTERVIEW', ' Préparer mon entretien ');
    expect(booking).toMatchObject({ kind: 'MOCK_INTERVIEW', goal: 'Préparer mon entretien', mentorName: first.name, cancelled: false });
    await expect(api.book(first.slots[0].id, 'ADVICE', 'x')).rejects.toMatchObject({ status: 409 });
    await api.giveUp(booking.id);
    expect((await api.mentors())[0].slots.map((s) => s.id)).toContain(booking.id);
    await expect(api.giveUp(booking.id)).rejects.toMatchObject({ status: 404 });
  });

  it('keeps the slots for everyone: three sessions to come at most, never two at once', async () => {
    loginAs(EMAIL.candidate);
    const slots = (await api.mentors()).flatMap((m) => m.slots);
    const mine = (await api.bookings()).find((b) => Date.parse(b.startsAt) > Date.now())!;
    db.mentoringSessions!.push({ ...db.mentoringSessions!.find((s) => s.id === slots[0].id)!, id: 'same-time', startsAt: mine.startsAt });
    await expect(api.book('same-time', 'ADVICE', 'x')).rejects.toMatchObject({ status: 409 });
    await api.book(slots[0].id, 'ADVICE', 'x');
    await api.book(slots[1].id, 'ADVICE', 'x');
    await expect(api.book(slots[2].id, 'ADVICE', 'x')).rejects.toMatchObject({ message: 'Vous avez déjà 3 séances à venir.' });
  });

  it('lets a recruiter open slots, call off a session and advise after another', async () => {
    loginAs(EMAIL.recruiter);
    expect((await api.saveProfile(profile)).name).toBe('Sami Haddad');
    const [slot] = await api.addSlots([inDays(9)], 30);
    await expect(api.addSlots([slot.startsAt], 30)).rejects.toMatchObject({ status: 409 });
    await expect(api.addSlots([inDays(-1)], 30)).rejects.toMatchObject({ status: 400 });
    await api.cancel(slot.id);
    const sessions = await api.mySessions();
    expect(sessions.some((s) => s.id === slot.id)).toBe(false);
    const booked = sessions.find((s) => s.kind)!;
    expect(booked.candidateName).toBe('Amira Trabelsi');
    await expect(api.giveFeedback(booked.id, 'Bravo')).rejects.toMatchObject({ status: 409 });
    await api.cancel(booked.id);

    loginAs(EMAIL.candidate);
    expect((await api.bookings()).find((b) => b.id === booked.id)?.cancelled).toBe(true);
    await expect(api.roomInfo(booked.id)).rejects.toMatchObject({ status: 409 });
    await expect(api.giveUp(booked.id)).rejects.toMatchObject({ status: 409 });
  });

  it('opens the room around the session, then takes advice and a rating', async () => {
    const session = db.mentoringSessions!.find((s) => s.candidateId && Date.parse(s.startsAt) > Date.now())!;
    session.startsAt = new Date(Date.now() - 60_000).toISOString();
    loginAs(EMAIL.candidate);
    expect(await api.roomInfo(session.id)).toMatchObject({ open: true, otherName: 'Sami Haddad', kind: 'ADVICE' });
    const { peerId } = await api.room.join(session.id, media);
    await api.room.chat(session.id, peerId, 'Bonjour');
    const sync = await api.room.sync(session.id, peerId, { media, received: [], chatCount: 0 });
    expect(sync.participants[0].displayName).toBe('Amira Trabelsi');
    expect(sync.chat).toHaveLength(1);
    expect((await api.rate(session.id, 4, ' ')).ratingComment).toBeNull();
    await expect(api.cancel(session.id)).rejects.toMatchObject({ status: 403 });

    loginAs(EMAIL.recruiter);
    expect((await api.giveFeedback(session.id, ' Bravo ')).feedback).toBe('Bravo');
    expect(await api.myProfile()).toMatchObject({ rating: 4, sessions: 1 });
    await expect(api.cancel(session.id)).rejects.toMatchObject({ status: 409 });
  });

  it('calls the right endpoints', async () => {
    const calls = mockHttp(() => ({ status: 200, data: [] }));
    await httpMentoringApi.myProfile();
    await httpMentoringApi.saveProfile(profile);
    await httpMentoringApi.mySessions();
    await httpMentoringApi.addSlots(['2027-01-04T16:00:00Z'], 30);
    await httpMentoringApi.cancel('s');
    await httpMentoringApi.giveFeedback('s', 'Bravo');
    await httpMentoringApi.mentors();
    await httpMentoringApi.bookings();
    await httpMentoringApi.book('s', 'ADVICE', 'CV');
    await httpMentoringApi.giveUp('s');
    await httpMentoringApi.rate('s', 5, null);
    await httpMentoringApi.roomInfo('s');
    await httpMentoringApi.room.leave('s', 'p');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'get /mentoring/me',
      'put /mentoring/me',
      'get /mentoring/me/sessions',
      'post /mentoring/me/sessions',
      'delete /mentoring/me/sessions/s',
      'put /mentoring/me/sessions/s/feedback',
      'get /mentoring/mentors',
      'get /mentoring/bookings',
      'put /mentoring/sessions/s/booking',
      'delete /mentoring/sessions/s/booking',
      'put /mentoring/sessions/s/rating',
      'get /mentoring/sessions/s/room',
      'delete /mentoring/sessions/s/room/peers/p',
    ]);
  });
});
