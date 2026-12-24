import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginAsNew, resetDb } from '../../test/mockDb';
import { tokenStore } from '../client';
import { createSeed, DB_VERSION } from './seed';
import { currentAccount, dataUrlToBlob, db, paginate, resetMockData, save, toDataUrl, viewer } from './store';

const KEY = 'smartrecruit_mock_db';

/** The store reads the browser storage once, when it is imported. */
async function reloadedWith(raw: string) {
  localStorage.setItem(KEY, raw);
  vi.resetModules();
  // The test setup mocks `store`, and a mock survives resetModules.
  return (await vi.importActual<typeof import('./store')>('./store')).db;
}

const jwt = (payload: object) => `h.${btoa(JSON.stringify(payload))}.s`;

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe('mock storage', () => {
  it('keeps the changes across a reload, except the images that were too large', async () => {
    const saved = createSeed();
    saved.companies[0].name = 'Renommée';
    saved.companies[0].photos = [{ id: 'p1', url: 'blob:gone' }, { id: 'p2', url: 'data:image/png;base64,eA==' }];
    saved.jobs[0].coverUrl = '/api/v1/jobs/x/cover?v=1';
    saved.covers = { [saved.jobs[1].id]: 'data:image/png;base64,eA==' };
    saved.jobs[1].coverUrl = '/kept';
    const loaded = await reloadedWith(JSON.stringify(saved));
    expect(loaded.companies[0].name).toBe('Renommée');
    expect(loaded.companies[0].photos!.map((p) => p.id)).toEqual(['p2']);
    expect(loaded.jobs[0].coverUrl).toBeNull();
    expect(loaded.jobs[1].coverUrl).toBe('/kept');
  });

  it.each([
    ['another version', JSON.stringify({ version: DB_VERSION - 1 })],
    ['corrupted data', '{'],
  ])('starts again from the seed with %s', async (_label, raw) => {
    const loaded = await reloadedWith(raw);
    expect(loaded).not.toBe(db);
    expect(loaded.version).toBe(DB_VERSION);
    expect(loaded.companies[0].name).toBe('Carthage Fret');
  });

  it('writes and forgets the demo data, and survives a full or blocked storage', () => {
    save();
    expect(localStorage.getItem(KEY)).toContain('Carthage Fret');
    resetMockData();
    expect(localStorage.getItem(KEY)).toBeNull();
    const storage = localStorage;
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { setItem: blocked, removeItem: blocked });
    try {
      expect(save).not.toThrow();
      expect(resetMockData).not.toThrow();
    } finally {
      vi.stubGlobal('localStorage', storage);
    }
  });
});

describe('mock session', () => {
  const signIn = (accessToken: string) => tokenStore.set({ accessToken, refreshToken: 'r' });

  it('trusts the claims of a real token', () => {
    signIn(jwt({ sub: 'u1', role: 'RECRUITER', emailVerified: false }));
    expect(currentAccount()).toMatchObject({ id: 'u1', role: 'RECRUITER', emailVerified: false });
    signIn(jwt({ sub: 'u1', role: 'RECRUITER' }));
    expect(currentAccount().emailVerified).toBe(true);
  });

  it.each([jwt({ role: 'ADMIN' }), jwt({ sub: 'u1' }), 'not-a-token'])('refuses an incomplete token', (token) => {
    signIn(token);
    expect(() => currentAccount()).toThrow(expect.objectContaining({ status: 401 }));
    expect(viewer()).toBeNull();
  });

  it('ends with the account', () => {
    const { id } = loginAsNew('CANDIDATE');
    expect(currentAccount()).not.toHaveProperty('password');
    db.accounts.find((a) => a.id === id)!.status = 'DISABLED';
    expect(viewer()).toBeNull();
  });
});

describe('mock helpers', () => {
  it('turns a file into a data URL and back', async () => {
    const url = await toDataUrl(new Blob(['héé'], { type: 'image/png' }));
    const blob = dataUrlToBlob(url);
    expect(blob.type).toBe('image/png');
    expect(await blob.text()).toBe('héé');
  });

  it('pages the rows, 1 to 50 at a time', () => {
    const rows = Array.from({ length: 60 }, (_, i) => i);
    expect(paginate(rows)).toMatchObject({ page: 0, size: 20, totalElements: 60, totalPages: 3 });
    expect(paginate(rows, 1, 500)).toMatchObject({ size: 50, content: rows.slice(50) });
    expect(paginate(rows, 0, 0).content).toEqual([0]);
  });
});
