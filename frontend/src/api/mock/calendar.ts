import { HttpError } from '../../lib/errors';
import type { CalendarConnection, CalendarProviderId } from '../../types';
import type { CalendarApi } from '../calendar';
import { delay, now, requireRole, uuid } from './store';

const STORAGE_KEY = 'smartrecruit_mock_calendar';
const PROVIDERS: CalendarProviderId[] = ['google', 'outlook'];
const LABEL: Record<CalendarProviderId, string> = { google: 'Google Agenda', outlook: 'Outlook' };

interface StoredConnection {
  status: 'CONNECTED' | 'NEEDS_RECONNECT';
  accountEmail: string;
  connectedAt: string;
}

/** accountId → provider → connection; pending states → { accountId, provider }. */
interface CalendarDb {
  connections: Record<string, Partial<Record<CalendarProviderId, StoredConnection>>>;
  pending: Record<string, { accountId: string; provider: CalendarProviderId }>;
}

function load(): CalendarDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as CalendarDb;
  } catch {
    // Corrupted or blocked storage: start empty.
  }
  return { connections: {}, pending: {} };
}

const state: CalendarDb = load();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: changes live until the next reload.
  }
}

function view(provider: CalendarProviderId, stored: StoredConnection | undefined): CalendarConnection {
  return {
    provider,
    label: LABEL[provider],
    configured: true,
    status: stored?.status ?? 'DISCONNECTED',
    accountEmail: stored?.accountEmail ?? null,
    connectedAt: stored?.connectedAt ?? null,
  };
}

/** Test helper: flags a connection as refused by the provider (NEEDS_RECONNECT). */
export function mockExpireCalendar(accountId: string, provider: CalendarProviderId) {
  const stored = state.connections[accountId]?.[provider];
  if (stored) {
    stored.status = 'NEEDS_RECONNECT';
    persist();
  }
}

/**
 * BE-INT-04 in the browser: both providers count as configured, and « authorize » points back to the SPA's own
 * callback route with a fake code, so the whole flow runs without leaving the app.
 */
export const mockCalendarApi: CalendarApi = {
  async connections() {
    await delay();
    const account = requireRole('RECRUITER');
    const mine = state.connections[account.id] ?? {};
    return PROVIDERS.map((provider) => view(provider, mine[provider]));
  },

  async authorize(provider) {
    await delay();
    const account = requireRole('RECRUITER');
    const key = uuid();
    state.pending[key] = { accountId: account.id, provider };
    persist();
    return `/recruiter/calendar/callback/${provider}?code=mock-code&state=${encodeURIComponent(key)}`;
  },

  async complete(provider, code, key) {
    await delay();
    const account = requireRole('RECRUITER');
    const pending = state.pending[key];
    delete state.pending[key];
    persist();
    if (!code || !pending || pending.accountId !== account.id || pending.provider !== provider) {
      throw new HttpError(400, 'Autorisation expirée ou invalide : relancez la connexion de l’agenda');
    }
    const stored: StoredConnection = { status: 'CONNECTED', accountEmail: account.email, connectedAt: now() };
    state.connections[account.id] = { ...state.connections[account.id], [provider]: stored };
    persist();
    return view(provider, stored);
  },

  async disconnect(provider) {
    await delay();
    const account = requireRole('RECRUITER');
    const mine = state.connections[account.id];
    if (mine) {
      delete mine[provider];
      persist();
    }
  },
};
