import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { db } from './store';
import { mockSubscriptionApi as subscription } from './subscription';

const fret = () => db.companies[0];
const kerkennah = () => db.companies[1];

beforeEach(resetDb);

describe('mock plan of a company (BE-SUB-01)', () => {
  it('counts the online offers against the limit of the free plan', async () => {
    loginAs(EMAIL.recruiter);
    expect(await subscription.quota()).toEqual({ plan: 'PREMIUM', activeOffers: 2, limit: null });
    loginAs(EMAIL.otherRecruiter);
    expect(await subscription.quota()).toEqual({ plan: 'FREE', activeOffers: 2, limit: 3 });
    loginAsNew('RECRUITER');
    expect(await statusOf(subscription.quota())).toBe(403);
  });

  it('changes at once and is audited, unless nothing changes', async () => {
    const { id } = loginAs(EMAIL.otherRecruiter);
    await subscription.changePlan(kerkennah().id, 'FREE');
    expect(db.audit.some((e) => e.action === 'COMPANY_PLAN_CHANGED')).toBe(false);
    expect(await subscription.changePlan(kerkennah().id, 'PREMIUM')).toMatchObject({ plan: 'PREMIUM', planSince: expect.any(String) });
    expect(db.audit[0]).toMatchObject({ action: 'COMPANY_PLAN_CHANGED', actorId: id });
  });

  it('is reserved to the owners of that company (403)', async () => {
    const { id } = loginAsNew('RECRUITER');
    fret().owners = [...fret().members];
    fret().members.push(id);
    expect(await statusOf(subscription.quota())).toBeNull();
    for (const call of [
      subscription.changePlan(fret().id, 'FREE'),
      subscription.keys(fret().id),
      subscription.webhook(),
      subscription.deliveries(),
    ]) {
      expect(await statusOf(call)).toBe(403);
    }
    loginAs(EMAIL.recruiter);
    expect(await statusOf(subscription.changePlan(kerkennah().id, 'FREE'))).toBe(403);
    expect(await statusOf(subscription.keys(kerkennah().id))).toBe(403);
  });
});

describe('mock API keys (BE-API-01)', () => {
  it('shows a key once, then only its prefix, until it is revoked', async () => {
    loginAs(EMAIL.recruiter);
    const created = await subscription.createKey(fret().id, ' Site ');
    expect(created).toMatchObject({ name: 'Site', key: expect.stringMatching(/^sr_demo_/) });
    const [listed] = await subscription.keys(fret().id);
    expect(listed).toMatchObject({ id: created.id, prefix: created.key!.slice(0, 10), key: null });
    expect(listed).not.toHaveProperty('companyId');
    await subscription.revokeKey(fret().id, created.id);
    expect(await subscription.keys(fret().id)).toEqual([]);
    expect(await statusOf(subscription.revokeKey(fret().id, created.id))).toBe(404);
    expect(db.audit.slice(0, 2).map((e) => e.action)).toEqual(['API_KEY_REVOKED', 'API_KEY_CREATED']);
  });

  it('checks the name (400) and stops at 10 keys (409)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(subscription.createKey(fret().id, ' '))).toBe(400);
    expect(await statusOf(subscription.createKey(fret().id, 'x'.repeat(101)))).toBe(400);
    for (let i = 0; i < 10; i++) await subscription.createKey(fret().id, `k${i}`);
    expect(await statusOf(subscription.createKey(fret().id, 'k11'))).toBe(409);
  });
});

describe('mock webhook (BE-API-02)', () => {
  it('shows its secret once and can be removed', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(subscription.webhook())).toBe(404);
    expect(await subscription.setWebhook('https://hooks.demo.tn/sr')).toMatchObject({ secret: expect.stringMatching(/^whsec_/) });
    expect(await subscription.webhook()).toMatchObject({ url: 'https://hooks.demo.tn/sr', secret: null });
    expect(await subscription.deliveries()).toEqual([]);
    await subscription.removeWebhook();
    expect(await statusOf(subscription.webhook())).toBe(404);
  });

  it.each(['http://hooks.demo.tn', 'https://localhost', 'hooks.demo.tn'])('refuses %s (400)', async (url) => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(subscription.setWebhook(url))).toBe(400);
  });
});
