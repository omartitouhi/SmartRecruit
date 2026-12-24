import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCandidatesApi as candidates } from './candidates';
import { buildPersonalDataArchive } from './personalData';
import { db } from './store';
import { mockSourcingApi as sourcing, mockTalentPoolApi as pool } from './talents';

const job = () => jobByTitle('Développeur·se backend');
const profileOf = (email: string) => db.profiles.find((p) => p.id === db.accounts.find((a) => a.email === email)!.id)!;
const visible = (searchable: boolean) => ({ phone: true, location: true, expectedSalary: true, searchable });
let candidate: string;

beforeEach(() => {
  resetDb();
  for (const profile of db.profiles) profile.visibility = visible(false);
  const profile = profileOf(EMAIL.candidate);
  profile.visibility = visible(true);
  candidate = profile.id;
  db.applications = [];
  loginAs(EMAIL.recruiter);
});

describe('mock talent pool (BE-COMP-07)', () => {
  it('keeps tagged candidates in lists, renamed then deleted', async () => {
    const list = await pool.create(' Java ');
    await pool.create('Data');
    await pool.put(list.id, candidate, ['senior']);
    await pool.put(list.id, candidate, ['senior', 'Tunis']);
    expect(await pool.lists()).toMatchObject([{ name: 'Data', candidates: 0 }, { name: 'Java', candidates: 1, tags: ['senior', 'Tunis'] }]);
    const [talent] = await pool.candidates(list.id);
    expect(talent).toMatchObject({ candidate: { id: candidate }, tags: ['senior', 'Tunis'] });
    expect(talent.candidate).not.toHaveProperty('email');

    await pool.rename(list.id, 'Backend');
    await pool.removeCandidate(list.id, candidate);
    expect(await pool.candidates(list.id)).toEqual([]);
    await pool.remove(list.id);
    expect((await pool.lists()).map((l) => l.name)).toEqual(['Data']);
  });

  it('refuses hidden candidates, bad names, unknown lists, too many lists and other accounts', async () => {
    const list = await pool.create('Java');
    expect(await statusOf(pool.put(list.id, profileOf(EMAIL.skander).id, []))).toBe(404);
    expect(await statusOf(pool.create(' '))).toBe(400);
    expect(await statusOf(pool.rename(list.id, 'x'.repeat(81)))).toBe(400);
    expect(await statusOf(pool.candidates('unknown'))).toBe(404);
    for (let i = 1; i < 50; i++) db.talentLists.push({ ...db.talentLists[0], id: `l${i}`, entries: [] });
    expect(await statusOf(pool.create('De trop'))).toBe(409);
    loginAsNew('RECRUITER');
    expect(await statusOf(pool.lists())).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(pool.lists())).toBe(403);
  });

  it('forgets a candidate who opts out, and tells them where they were kept', async () => {
    const list = await pool.create('Java');
    await pool.put(list.id, candidate, ['à surveiller']);
    const archive = buildPersonalDataArchive(candidate, null);
    expect(archive.talentPools).toEqual([{ company: expect.any(String), addedAt: expect.any(String) }]);

    loginAs(EMAIL.candidate);
    await candidates.saveVisibility(visible(false));
    expect(db.talentLists[0].entries).toEqual([]);
  });
});

describe('mock sourcing (BE-REC-02)', () => {
  it('ranks the candidates who opted in, then invites one once', async () => {
    const other = profileOf(EMAIL.skander);
    other.visibility = visible(true);
    const ranked = await sourcing.recommended(job().id);
    expect(ranked.map((r) => r.candidate.id).sort()).toEqual([candidate, other.id].sort());
    expect(ranked[0].score).toBeGreaterThanOrEqual(ranked[1].score);

    await sourcing.invite(job().id, candidate);
    expect((await sourcing.recommended(job().id)).find((r) => r.candidate.id === candidate)?.invited).toBe(true);
    expect(await statusOf(sourcing.invite(job().id, candidate))).toBe(409);
    expect(buildPersonalDataArchive(candidate, null).jobInvitations).toEqual([{ jobId: job().id, invitedAt: expect.any(String) }]);
  });

  it('invites only findable candidates to a published offer of the company', async () => {
    expect(await statusOf(sourcing.invite(job().id, 'unknown'))).toBe(404);
    job().status = 'CLOSED';
    expect(await statusOf(sourcing.invite(job().id, candidate))).toBe(409);
    job().companyId = 'elsewhere';
    expect(await statusOf(sourcing.recommended(job().id))).toBe(403);
  });
});
