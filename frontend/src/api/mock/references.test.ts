import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockHttp } from '../../test/http';
import { httpReferencesApi } from '../references';
import { mockCandidatesApi } from './candidates';
import { buildPersonalDataArchive } from './personalData';
import { mockReferencesApi as api } from './references';
import { db } from './store';

beforeEach(resetDb);

const referee = (email = 'hela@demo.tn') => ({ name: 'Hela', email, relation: 'MANAGER' as const, workedAt: 'Sahel' });
const answer = { ratings: { SKILLS: 4 }, strengths: 'Fiable', improvements: null, workAgain: 'YES' as const };

describe('mock references (BE-REF-01 to 03)', () => {
  it('goes from the request to the answer, which the candidate never sees', async () => {
    const candidate = loginAs(EMAIL.candidate);
    const [request] = await api.mine();
    const id = request.applicationId;
    const added = await api.add(id, referee());
    expect(await statusOf(api.add(id, referee()))).toBe(409);
    expect(await statusOf(api.add(id, referee(EMAIL.candidate)))).toBe(400);
    expect(await statusOf(api.remind(id, added.id))).toBe(409);

    expect(await api.form(added.id)).toMatchObject({ refereeName: 'Hela', candidateName: 'Amira Trabelsi' });
    await api.answer(added.id, answer);
    expect(await statusOf(api.answer(added.id, answer))).toBe(404);
    expect(await statusOf(api.remove(id, added.id))).toBe(409);
    expect((await api.mine())[0].references[0]).toEqual({ id: added.id, ...referee(), status: 'ANSWERED', sentAt: added.sentAt });
    expect(buildPersonalDataArchive(candidate.id, null).references).toHaveLength(1);

    loginAs(EMAIL.otherRecruiter);
    expect((await api.ofApplication(id)).references[0].answer).toEqual(answer);
    loginAs(EMAIL.candidate);
    await mockCandidatesApi.deleteMyAccount();
    expect(db.references!.some((r) => r.applicationId === id)).toBe(false);
  });

  it('reminds after two days, renews an expired link, takes a refusal', async () => {
    loginAs(EMAIL.candidate);
    const id = (await api.mine())[0].applicationId;
    const added = await api.add(id, referee());
    db.references!.find((r) => r.id === added.id)!.sentAt = new Date(Date.now() - 20 * 86_400_000).toISOString();
    expect((await api.mine())[0].references[0].status).toBe('EXPIRED');
    expect(await statusOf(api.form(added.id))).toBe(404);
    expect((await api.remind(id, added.id)).status).toBe('WAITING');
    await api.refuse(added.id);
    expect((await api.mine())[0].references[0].status).toBe('REFUSED');
    const other = await api.add(id, referee('karim@demo.tn'));
    await api.remove(id, other.id);
    expect((await api.mine())[0].references).toHaveLength(1);
    expect(await statusOf(api.remove(id, other.id))).toBe(404);
  });

  it('is asked by the company, from the interview on', async () => {
    const accepted = db.applications.find((a) => a.status === 'ACCEPTED')!;
    const early = db.applications.find((a) => a.status === 'IN_REVIEW' && a.jobId === accepted.jobId)!;
    loginAs(EMAIL.recruiter);
    expect((await api.ofApplication(accepted.id)).wanted).toBeNull();
    expect((await api.ask(accepted.id, 1)).wanted).toBe(1);
    expect((await api.ask(accepted.id, 3)).wanted).toBe(3);
    expect(await statusOf(api.ask(early.id, 1))).toBe(409);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(api.ofApplication(accepted.id))).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(api.add(accepted.id, referee()))).toBe(404);
  });

  it('calls the right endpoints', async () => {
    const calls = mockHttp(() => ({ status: 200, data: {} }));
    await httpReferencesApi.ofApplication('a');
    await httpReferencesApi.ask('a', 2);
    await httpReferencesApi.mine();
    await httpReferencesApi.add('a', referee());
    await httpReferencesApi.remind('a', 'r');
    await httpReferencesApi.remove('a', 'r');
    await httpReferencesApi.form('t');
    await httpReferencesApi.answer('t', answer);
    await httpReferencesApi.refuse('t');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'get /applications/a/references',
      'put /applications/a/references/request',
      'get /applications/references/me',
      'post /applications/a/references',
      'post /applications/a/references/r/reminder',
      'delete /applications/a/references/r',
      'post /applications/references/form',
      'post /applications/references/answer',
      'post /applications/references/refusal',
    ]);
    expect(JSON.parse(String(calls[3].data)).consent).toBe(true);
    expect(JSON.parse(String(calls[7].data))).toEqual({ token: 't', ...answer });
  });
});
