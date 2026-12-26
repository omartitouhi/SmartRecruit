import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockCampaignsApi as campaigns, mockCompanyMessagesApi as messages } from './campaigns';
import { mockCandidatesApi } from './candidates';
import { buildPersonalDataArchive } from './personalData';
import { db } from './store';
import { mockTalentPoolApi as pool } from './talents';

beforeEach(resetDb);

async function listWithCandidate(tags: string[]) {
  const candidate = loginAs(EMAIL.candidate);
  db.campaigns = [];
  db.profiles.find((p) => p.id === candidate.id)!.visibility = { phone: true, location: true, expectedSalary: true, searchable: true };
  loginAs(EMAIL.recruiter);
  const list = await pool.create('Java');
  await pool.put(list.id, candidate.id, tags);
  return { listId: list.id, candidate };
}

const request = (listId: string, tag: string | null = null) => ({ listId, tag, jobId: null, subject: 'Un poste', message: 'Bonjour {prenom}' });

describe('mock campaigns (BE-CAMP-01, BE-CAMP-02)', () => {
  it('reaches the list once a week and follows the answers', async () => {
    const { listId, candidate } = await listWithCandidate(['Java']);
    expect(await statusOf(campaigns.send(request(listId, 'PHP')))).toBe(409);
    const { campaign, skipped } = await campaigns.send(request(listId, 'Java'));
    expect([campaign.recipients, skipped]).toEqual([1, 0]);
    expect(await statusOf(campaigns.send(request(listId)))).toBe(409);

    loginAs(EMAIL.candidate);
    const [message] = await messages.received();
    expect(message.message).toBe(`Bonjour ${db.profiles.find((p) => p.id === candidate.id)!.firstName}`);
    await messages.markRead(message.id);
    await messages.reply(message.id, 'INTERESTED', ' Oui ');
    expect(buildPersonalDataArchive(candidate.id, null).companyMessages).toMatchObject([{ reply: 'INTERESTED', replyText: 'Oui' }]);

    loginAs(EMAIL.recruiter);
    expect((await campaigns.list())[0]).toMatchObject({ read: 1, interested: 1, declined: 0 });
    expect((await campaigns.recipients(campaign.id))[0]).toMatchObject({ reply: 'INTERESTED', candidate: { id: candidate.id } });
    loginAs(EMAIL.otherRecruiter);
    expect(await campaigns.list()).toEqual([]);
    expect(await statusOf(campaigns.recipients(campaign.id))).toBe(404);
    expect(await statusOf(campaigns.send(request(listId)))).toBe(404);
  });

  it('keeps the messages of others private and erases them with the account', async () => {
    const { listId } = await listWithCandidate([]);
    const { campaign } = await campaigns.send(request(listId));
    const [{ id }] = await campaigns.recipients(campaign.id);
    loginAs(EMAIL.skander);
    expect(await statusOf(messages.reply(id, 'DECLINED', null))).toBe(404);
    loginAs(EMAIL.candidate);
    await mockCandidatesApi.deleteMyAccount();
    expect(db.campaigns![0].recipients).toEqual([]);
  });
});
