import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockCareerApi as career } from './career';
import { db } from './store';

beforeEach(resetDb);

describe('mock career path (AI-CAREER-01)', () => {
  it('suggests jobs, follows the steps and keeps them when read again', async () => {
    loginAs(EMAIL.candidate);
    expect(await career.mine()).toBeNull();
    const [best] = await career.targets();
    expect(best.offers).toBeGreaterThan(0);
    const last = (await career.targets()).at(-1)!;
    const path = await career.choose(last.title);
    expect(path.skills.length).toBeGreaterThan(0);
    const skill = path.skills.find((s) => !s.inCv)!;
    for (const step of [0, 1, 2]) await career.markStep(skill.name, step, true);
    const after = (await career.mine())!;
    expect(after.readiness).toBeGreaterThan(path.readiness);
    expect((await career.choose(last.title)).readiness).toBe(after.readiness);
    await career.remove();
    expect(await career.mine()).toBeNull();
  });

  it('refuses an unknown job, an unknown skill and a recruiter', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(career.choose('Astronaute'))).toBe(404);
    expect(await statusOf(career.choose('Senior'))).toBe(404);
    expect(await statusOf(career.markStep('Java', 0, true))).toBe(404);
    db.accounts.forEach((a) => a.role === 'CANDIDATE' && db.profiles.forEach((p) => (p.cvUrl = null)));
    expect(await career.targets()).toEqual([]);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(career.mine())).toBe(403);
  });
});
