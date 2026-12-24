import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import type { TechnicalTest } from '../../types';
import { mockAlertsApi as alerts, mockBadgesApi as badges, mockTemplatesApi as templates, mockTestsApi as tests } from './jobExtras';
import { db } from './store';

const backend = () => jobByTitle('Développeur·se backend').id;
const dataEngineer = () => jobByTitle('Data engineer').id;

const definition = (patch: Partial<TechnicalTest> = {}): TechnicalTest => ({
  durationMinutes: 20,
  passScore: 50,
  skill: ' SQL ',
  questions: [
    { text: 'Clé primaire ?', options: ['Unique', 'Nulle'], correct: 0 },
    { text: 'Jointure ?', options: ['GROUP', 'JOIN'], correct: 1 },
  ],
  ...patch,
});

beforeEach(resetDb);
afterEach(() => vi.useRealTimers());

describe('mock job alerts (BE-JOB-07)', () => {
  it('keeps the alerts of each candidate apart, newest first', async () => {
    loginAs(EMAIL.candidate);
    await alerts.create({ keyword: ' java ' });
    const second = await alerts.create({ name: 'Sfax', location: 'Sfax', skills: ['SQL'], contractType: 'CDI', experienceLevel: 'JUNIOR' });
    const mine = await alerts.list();
    expect(mine.map((a) => a.keyword ?? a.location)).toEqual(['Sfax', 'java']);
    expect(mine[0]).not.toHaveProperty('candidateId');

    loginAs(EMAIL.skander);
    expect(await alerts.list()).toEqual([]);
    expect(await statusOf(alerts.remove(second.id))).toBe(404);

    loginAs(EMAIL.candidate);
    await alerts.remove(second.id);
    expect(await alerts.list()).toHaveLength(1);
  });

  it('needs a criterion (400), stops at 5 alerts (409) and is reserved to candidates', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(alerts.create({ name: 'Vide', keyword: ' ' }))).toBe(400);
    for (let i = 0; i < 5; i++) await alerts.create({ keyword: `k${i}` });
    expect(await statusOf(alerts.create({ keyword: 'k6' }))).toBe(409);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(alerts.list())).toBe(403);
  });
});

describe('mock offer templates (BE-JOB-13)', () => {
  it('copies an offer, shares the template within the company and removes it', async () => {
    loginAs(EMAIL.recruiter);
    const created = await templates.create(backend(), ' Dev Java ');
    await templates.create(backend(), 'Alternance');
    expect(created).toMatchObject({ name: 'Dev Java', offer: { id: backend() } });
    expect((await templates.list()).map((t) => t.name)).toEqual(['Alternance', 'Dev Java']);

    loginAs(EMAIL.otherRecruiter);
    expect(await templates.list()).toEqual([]);
    expect(await statusOf(templates.remove(created.id))).toBe(404);

    loginAs(EMAIL.recruiter);
    await templates.remove(created.id);
    expect(await templates.list()).toHaveLength(1);
  });

  it('refuses a bad name (400), the offer of another company or no company (403) and a 51st template (409)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(templates.create(backend(), ' '))).toBe(400);
    expect(await statusOf(templates.create(backend(), 'x'.repeat(151)))).toBe(400);
    expect(await statusOf(templates.create(dataEngineer(), 'Data'))).toBe(403);
    for (let i = 0; i < 50; i++) await templates.create(backend(), `Modèle ${i}`);
    expect(await statusOf(templates.create(backend(), 'De trop'))).toBe(409);
    loginAsNew('RECRUITER');
    expect(await statusOf(templates.list())).toBe(403);
  });
});

describe('mock technical tests (BE-JOB-11)', () => {
  const define = async (patch?: Partial<TechnicalTest>) => {
    loginAs(EMAIL.otherRecruiter);
    return tests.save(dataEngineer(), definition(patch));
  };

  it('is defined and removed by the company of the offer only', async () => {
    loginAs(EMAIL.otherRecruiter);
    expect(await tests.get(dataEngineer())).toBeNull();
    expect(await tests.results(dataEngineer())).toEqual([]);
    expect((await define()).skill).toBe('SQL');
    expect((await define({ skill: ' ' })).skill).toBeNull();
    loginAs(EMAIL.recruiter);
    expect(await statusOf(tests.get(dataEngineer()))).toBe(403);
    expect(await statusOf(tests.save(dataEngineer(), definition()))).toBe(403);
    loginAs(EMAIL.otherRecruiter);
    await tests.remove(dataEngineer());
    expect(await tests.get(dataEngineer())).toBeNull();
  });

  it.each<[string, Partial<TechnicalTest>]>([
    ['a duration over 180 minutes', { durationMinutes: 181 }],
    ['a pass score over 100', { passScore: 101 }],
    ['a skill over 100 characters', { skill: 'x'.repeat(101) }],
    ['no question', { questions: [] }],
    ['a blank question', { questions: [{ text: ' ', options: ['a', 'b'], correct: 0 }] }],
    ['a single option', { questions: [{ text: 'Q', options: ['a'], correct: 0 }] }],
    ['a blank option', { questions: [{ text: 'Q', options: ['a', ' '], correct: 0 }] }],
    ['a correct answer out of the options', { questions: [{ text: 'Q', options: ['a', 'b'], correct: 2 }] }],
  ])('refuses %s (400), like job-service', async (_label, patch) => {
    expect(await statusOf(define(patch))).toBe(400);
  });

  it('runs once, hides the right answers, scores and freezes the test', async () => {
    await define();
    const candidate = loginAs(EMAIL.candidate);
    expect(await tests.mine([dataEngineer(), backend()])).toEqual([
      expect.objectContaining({ jobId: dataEngineer(), state: 'NOT_STARTED', questionCount: 2, score: null }),
    ]);
    expect(await statusOf(tests.submit(dataEngineer(), {}))).toBe(409);

    const running = await tests.start(dataEngineer());
    expect(running.questions[0]).toEqual({ id: '0', text: 'Clé primaire ?', options: ['Unique', 'Nulle'] });
    // Starting again resumes the same attempt.
    expect((await tests.start(dataEngineer())).expiresAt).toBe(running.expiresAt);
    expect((await tests.mine([dataEngineer()]))[0].state).toBe('IN_PROGRESS');

    expect(await tests.submit(dataEngineer(), { 0: 0, 1: 0 })).toMatchObject({ state: 'SUBMITTED', score: 50 });
    expect(await statusOf(tests.submit(dataEngineer(), {}))).toBe(409);
    expect(await statusOf(tests.start(dataEngineer()))).toBe(409);

    loginAs(EMAIL.otherRecruiter);
    expect(await tests.results(dataEngineer())).toEqual([expect.objectContaining({ candidateId: candidate.id, score: 50, passed: true })]);
    expect(await statusOf(tests.save(dataEngineer(), definition()))).toBe(409);
    expect(await statusOf(tests.remove(dataEngineer()))).toBe(409);
  });

  it('needs an application (403) and a test (404)', async () => {
    await define();
    loginAs(EMAIL.skander);
    expect(await statusOf(tests.start(dataEngineer()))).toBe(403);
    expect(await statusOf(tests.start(backend()))).toBe(404);
  });

  it('expires when the time is over', async () => {
    await define({ durationMinutes: 1 });
    loginAs(EMAIL.candidate);
    await tests.start(dataEngineer());
    vi.useFakeTimers({ now: Date.now() + 66_000 });
    expect((await tests.mine([dataEngineer()]))[0].state).toBe('EXPIRED');
    expect(await statusOf(tests.submit(dataEngineer(), { 0: 0 }))).toBe(409);
    expect(await statusOf(tests.start(dataEngineer()))).toBe(409);
  });
});

describe('mock skill badges (BE-JOB-12)', () => {
  it('gives the best passing score of each skill, with its level', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const attempt = (jobId: string, skill: string | null, score: number | null) => {
      db.tests[jobId] = definition({ skill });
      db.testAttempts.push({ jobId, candidateId: id, expiresAt: '2026-10-01T10:00:00Z', submittedAt: '2026-10-01T09:00:00Z', score });
    };
    attempt('j1', 'Java', 80);
    attempt('j2', 'Java', 95);
    attempt('j3', 'SQL', 75);
    attempt('j4', 'Go', 60);
    attempt('j5', 'Rust', 40);
    attempt('j6', null, 100);
    attempt('j7', 'Kafka', null);
    expect((await badges.list()).map((b) => `${b.skill} ${b.level} ${b.score}`)).toEqual(['Java EXPERT 95', 'SQL ADVANCED 75', 'Go INTERMEDIATE 60']);
    loginAs(EMAIL.recruiter);
    expect(await badges.list(id)).toHaveLength(3);
  });

  it('hides the badges of a candidate from the other candidates', async () => {
    const { id } = loginAs(EMAIL.candidate);
    expect(await badges.list(id)).toEqual([]);
    loginAs(EMAIL.skander);
    expect(await statusOf(badges.list(id))).toBe(403);
  });
});
