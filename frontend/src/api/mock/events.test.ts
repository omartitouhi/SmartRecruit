import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import type { RecruitmentEventInput } from '../../types';
import { mockEventsApi as events } from './events';
import { db } from './store';

const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const input = (patch: Partial<RecruitmentEventInput> = {}): RecruitmentEventInput => ({
  title: ' Forum ',
  description: null,
  startsAt: inDays(5),
  location: null,
  onlineUrl: 'https://meet.demo.tn/forum',
  capacity: 1,
  jobIds: [],
  ...patch,
});

beforeEach(resetDb);

describe('mock recruiting events (BE-EVT-01)', () => {
  it('gives the seats in order, tells the link to seated candidates only and moves the waiting list up', async () => {
    loginAs(EMAIL.recruiter);
    const { id, title } = await events.save(undefined, input());
    expect(title).toBe('Forum');

    loginAs(EMAIL.candidate);
    expect(await events.register(id)).toMatchObject({ myPlace: 'REGISTERED', onlineUrl: 'https://meet.demo.tn/forum' });
    expect((await events.register(id)).registered).toBe(1);
    const second = loginAs(EMAIL.skander);
    expect(await events.register(id)).toMatchObject({ myPlace: 'WAITING', online: true, onlineUrl: null, registered: 1, waiting: 1 });
    expect((await events.upcoming())[0]).toMatchObject({ id, myPlace: 'WAITING' });

    loginAs(EMAIL.candidate);
    expect(await events.unregister(id)).toMatchObject({ myPlace: null, registered: 1, waiting: 0 });
    db.events.find((e) => e.id === id)!.registrations.push({ candidateId: 'erased', registeredAt: inDays(0) });
    loginAs(EMAIL.recruiter);
    expect(await events.registrations(id)).toEqual([
      expect.objectContaining({ candidateId: second.id, candidateName: 'Skander Jaziri', place: 'REGISTERED' }),
      expect.objectContaining({ candidateId: 'erased', candidateName: null, place: 'WAITING' }),
    ]);
  });

  it('hides past and cancelled events from candidates and closes them (409)', async () => {
    loginAs(EMAIL.recruiter);
    const { id } = await events.save(undefined, input());
    expect((await events.cancel(id)).cancelled).toBe(true);
    expect((await events.ofCompany()).map((e) => e.id)).toContain(id);
    expect(await statusOf(events.save(id, input()))).toBe(409);
    loginAs(EMAIL.candidate);
    expect((await events.upcoming()).map((e) => e.id)).not.toContain(id);
    expect(await statusOf(events.register(id))).toBe(409);
    const seeded = db.events[0];
    seeded.startsAt = inDays(-1);
    expect(await events.upcoming()).toEqual([]);
    expect(await statusOf(events.register(seeded.id))).toBe(409);
    expect(await statusOf(events.register('nope'))).toBe(404);
  });

  it('updates an event without going below the seats given (409)', async () => {
    loginAs(EMAIL.recruiter);
    const { id } = await events.save(undefined, input({ capacity: 2 }));
    for (const email of [EMAIL.candidate, EMAIL.skander]) {
      loginAs(email);
      await events.register(id);
    }
    loginAs(EMAIL.recruiter);
    expect(await statusOf(events.save(id, input({ capacity: 1 })))).toBe(409);
    expect(await events.save(id, input({ capacity: 3, location: 'Tunis', onlineUrl: null }))).toMatchObject({ capacity: 3, location: 'Tunis', online: false, registered: 2 });
  });

  it.each<[string, Partial<RecruitmentEventInput>]>([
    ['a blank title', { title: ' ' }],
    ['a past date', { startsAt: inDays(-1) }],
    ['an unreadable date', { startsAt: '' }],
    ['a link that is not https', { onlineUrl: 'http://meet.demo.tn' }],
    ['no seat', { capacity: 0 }],
    ['more than 5000 seats', { capacity: 5001 }],
    ['neither place nor link', { location: ' ', onlineUrl: null }],
  ])('refuses %s (400)', async (_label, patch) => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(events.save(undefined, input(patch)))).toBe(400);
  });

  it('belongs to one company: offers of another (400), its events (404), no company (403)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(events.save(undefined, input({ jobIds: [jobByTitle('Data engineer').id] })))).toBe(400);
    const { id } = await events.save(undefined, input({ jobIds: [jobByTitle('Développeur·se backend').id] }));
    loginAs(EMAIL.otherRecruiter);
    expect(await events.ofCompany()).toEqual([]);
    for (const call of [events.cancel(id), events.registrations(id), events.save(id, input())]) expect(await statusOf(call)).toBe(404);
    loginAsNew('RECRUITER');
    expect(await statusOf(events.ofCompany())).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(events.ofCompany())).toBe(403);
  });
});
