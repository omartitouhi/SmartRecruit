import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCalendarApi as calendar, mockExpireCalendar } from './calendar';

beforeEach(() => {
  resetDb();
  localStorage.removeItem('smartrecruit_mock_calendar');
});

const stateOf = (url: string) => new URL(url, 'http://spa.test').searchParams.get('state') ?? '';

describe('mock calendar connections (BE-INT-04)', () => {
  it('connects without leaving the app, then disconnects', async () => {
    const account = loginAsNew('RECRUITER', 'agenda@demo.tn');
    expect((await calendar.connections()).map((c) => c.status)).toEqual(['DISCONNECTED', 'DISCONNECTED']);

    const url = await calendar.authorize('google');
    expect(url).toMatch(/^\/recruiter\/calendar\/callback\/google\?code=mock-code&state=/);
    const connected = await calendar.complete('google', 'mock-code', stateOf(url));
    expect(connected).toMatchObject({ provider: 'google', status: 'CONNECTED', accountEmail: account.email });
    expect((await calendar.connections())[0].status).toBe('CONNECTED');

    mockExpireCalendar(account.id, 'google');
    expect((await calendar.connections())[0].status).toBe('NEEDS_RECONNECT');

    await calendar.disconnect('google');
    await calendar.disconnect('outlook');
    expect((await calendar.connections())[0]).toMatchObject({ status: 'DISCONNECTED', accountEmail: null });
  });

  it('refuses a reused state, a state of another provider and non-recruiters', async () => {
    loginAs(EMAIL.recruiter);
    const url = await calendar.authorize('outlook');
    expect(await statusOf(calendar.complete('google', 'mock-code', stateOf(url)))).toBe(400);
    expect(await statusOf(calendar.complete('outlook', 'mock-code', stateOf(url)))).toBe(400);

    loginAs(EMAIL.candidate);
    expect(await statusOf(calendar.connections())).toBe(403);
  });
});
