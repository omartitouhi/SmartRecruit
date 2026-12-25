import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockFairnessApi as fairness } from './fairness';
import { db } from './store';

const mine = (status: string) => {
  const me = db.accounts.find((a) => a.email === EMAIL.candidate)!;
  return db.applications.find((a) => a.candidateId === me.id && a.status === status)!;
};

beforeEach(resetDb);

describe('mock fairness centre (BE-FAIR-02, BE-FAIR-03)', () => {
  it('shows the example, and the real figures of one offer', async () => {
    loginAs(EMAIL.recruiter);
    const all = await fairness.report();
    expect(all.dimensions.map((d) => d.key)).toEqual(['EDUCATION', 'LOCATION', 'EXPERIENCE']);
    expect(all.humanReviews.pending).toBe(1);
    const one = await fairness.report({ jobId: db.jobs[0].id });
    expect(one.applications).toBe(6);
    expect(one.engines[0].engine).toBe('rules');
    expect((await fairness.report({ jobId: db.jobs[2].id })).averageScore).toBeNull();
    loginAs(EMAIL.candidate);
    expect(await statusOf(fairness.report())).toBe(403);
    loginAsNew('RECRUITER');
    expect(await statusOf(fairness.report())).toBe(403);
    expect(await fairness.reviews()).toEqual([]);
  });

  it('answers a request once, and only with what applies', async () => {
    loginAs(EMAIL.recruiter);
    const [review] = await fairness.reviews(db.jobs[0].id);
    expect(await statusOf(fairness.answer('nope', 'CONFIRMED', 'x'))).toBe(404);
    expect(await statusOf(fairness.answer(review.id, 'REOPENED', 'x'))).toBe(409);
    expect(await statusOf(fairness.answer(review.id, 'SCORE_SET_ASIDE', ' '))).toBe(400);
    expect(await fairness.answer(review.id, 'SCORE_SET_ASIDE', 'Projet Spring non compté')).toMatchObject({ outcome: 'SCORE_SET_ASIDE' });
    expect(await statusOf(fairness.answer(review.id, 'CONFIRMED', 'x'))).toBe(409);
    expect((await fairness.report()).humanReviews).toMatchObject({ pending: 0, answered: 1, changed: 1 });
  });

  it('lets the candidate ask about a score or a refusal, once', async () => {
    loginAs(EMAIL.candidate);
    const rejected = mine('REJECTED');
    const asked = await fairness.askReview(rejected.id, ' ');
    expect(asked).toMatchObject({ reason: null, answeredAt: null });
    expect(await statusOf(fairness.askReview(rejected.id, ''))).toBe(409);
    expect(await statusOf(fairness.askReview('nope', ''))).toBe(404);
    expect(await statusOf(fairness.askReview(db.applications[0].id, ''))).toBe(403);
    mine('RECEIVED').status = 'WITHDRAWN';
    expect(await statusOf(fairness.askReview(mine('WITHDRAWN').id, ''))).toBe(409);
    expect((await fairness.myReviews()).map((r) => r.id)).toEqual([asked.id]);

    loginAs(EMAIL.recruiter);
    expect(await statusOf(fairness.answer(asked.id, 'CONFIRMED', 'x'))).toBe(403); // another company
    db.jobs.find((j) => j.id === rejected.jobId)!.companyId = db.companies[0].id;
    expect(await fairness.answer(asked.id, 'REOPENED', 'Dossier repris')).toMatchObject({ applicationStatus: 'IN_REVIEW' });
    loginAs(EMAIL.candidate);
    expect(rejected.statusHistory.at(-1)).toMatchObject({ status: 'IN_REVIEW', message: 'Dossier repris' });
    expect(await statusOf(fairness.askReview(rejected.id, ''))).toBe(409);
  });
});
