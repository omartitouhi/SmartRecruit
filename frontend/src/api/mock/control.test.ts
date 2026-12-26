import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAs, EMAIL, resetDb, statusOf } from '../../test/mockDb';
import { mockHttp } from '../../test/http';
import { httpControlApi, type NewAnnouncement } from '../control';
import { mockControlApi as api, mockFlags } from './control';
import { today } from './store';

beforeEach(resetDb);
afterEach(() => vi.unstubAllGlobals());

const news = (over: Partial<NewAnnouncement> = {}): NewAnnouncement => ({ message: 'Maintenance dimanche', tone: 'WARNING', audience: 'ALL', startsAt: null, endsAt: null, ...over });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe('mock control centre (BE-CTRL-01, 02, AI-USAGE-01)', () => {
  it('switches a feature, which the flags then show', async () => {
    loginAs('admin@demo.tn');
    expect((await api.features()).every((f) => f.enabled === null)).toBe(true);
    expect(await api.switchFeature('mentoring', false)).toMatchObject({ key: 'mentoring', enabled: false });
    expect(mockFlags()).toEqual({ mentoring: false });
    expect(await statusOf(api.switchFeature('nothing' as 'events', true))).toBe(404);
    loginAs(EMAIL.candidate);
    expect(await statusOf(api.features())).toBe(403);
  });

  it('shows an announcement to its audience, during its period', async () => {
    loginAs('admin@demo.tn');
    const all = await api.announce(news());
    await api.announce(news({ message: 'Recruteurs', audience: 'RECRUITER', endsAt: inDays(1) }));
    await api.announce(news({ message: 'Plus tard', startsAt: inDays(1) }));
    expect(await statusOf(api.announce(news({ endsAt: inDays(-1) })))).toBe(400);
    expect(await statusOf(api.announce(news({ message: ' ' })))).toBe(400);
    expect((await api.announcements()).map((a) => a.message)[0]).toBe('Plus tard');
    expect(await api.currentAnnouncements()).toHaveLength(2);
    loginAs(EMAIL.candidate);
    expect(await api.currentAnnouncements()).toEqual([{ id: all.id, message: 'Maintenance dimanche', tone: 'WARNING' }]);
    loginAs('admin@demo.tn');
    await api.removeAnnouncement(all.id);
    expect(await statusOf(api.removeAnnouncement(all.id))).toBe(404);
  });

  it('adds up the usage of the period', async () => {
    loginAs('admin@demo.tn');
    const usage = await api.aiUsage(today(), today());
    expect(usage.days).toHaveLength(1);
    expect(usage.features.reduce((n, f) => n + f.calls, 0)).toBe(usage.total.calls);
  });

  it('calls the right endpoints', async () => {
    const calls = mockHttp(() => ({ status: 200, data: {} }));
    await httpControlApi.features();
    await httpControlApi.switchFeature('events', true);
    await httpControlApi.currentAnnouncements();
    await httpControlApi.announcements();
    await httpControlApi.announce(news());
    await httpControlApi.removeAnnouncement('a');
    await httpControlApi.aiUsage('2026-01-01', '2026-01-31');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'get /dashboard/admin/control/features',
      'put /dashboard/admin/control/features/events',
      'get /dashboard/announcements',
      'get /dashboard/admin/control/announcements',
      'post /dashboard/admin/control/announcements',
      'delete /dashboard/admin/control/announcements/a',
      'get /ai/usage',
    ]);
    expect(calls[6].params).toEqual({ from: '2026-01-01', to: '2026-01-31' });
  });
});
