import type { CalendarConnection, CalendarProviderId } from '../types';
import { apiClient, isMocked } from './client';
import { mockCalendarApi } from './mock/calendar';

export type { CalendarConnection, CalendarConnectionStatus, CalendarProviderId } from '../types';

export interface CalendarApi {
  /** Une entrée par fournisseur, toujours dans le même ordre (Google puis Outlook). */
  connections(): Promise<CalendarConnection[]>;
  /** URL d'autorisation où envoyer le navigateur ; 503 si le fournisseur n'est pas configuré. */
  authorize(provider: CalendarProviderId): Promise<string>;
  /** Remet au backend le code et le state reçus sur /recruiter/calendar/callback/:provider. */
  complete(provider: CalendarProviderId, code: string, state: string): Promise<CalendarConnection>;
  disconnect(provider: CalendarProviderId): Promise<void>;
}

export const isCalendarProvider = (value: string | undefined): value is CalendarProviderId =>
  value === 'google' || value === 'outlook';

/** Envoie le navigateur vers le fournisseur ; une URL relative (mode démo) reste dans l'application. */
export function openAuthorizationUrl(url: string, navigate: (to: string) => void) {
  if (url.startsWith('/')) navigate(url);
  else window.location.assign(url);
}

export const CALENDAR_LABEL: Record<CalendarProviderId, string> = { google: 'Google Agenda', outlook: 'Outlook' };

// application-service — CalendarController (API_CONTRACTS.md, BE-INT-04).
export const httpCalendarApi: CalendarApi = {
  async connections() {
    return (await apiClient.get<CalendarConnection[]>('/calendar/connections')).data;
  },
  async authorize(provider) {
    return (await apiClient.post<{ authorizationUrl: string }>(`/calendar/${provider}/authorize`)).data.authorizationUrl;
  },
  async complete(provider, code, state) {
    return (await apiClient.post<CalendarConnection>(`/calendar/${provider}/callback`, { code, state })).data;
  },
  async disconnect(provider) {
    await apiClient.delete(`/calendar/${provider}`);
  },
};

// Interviews live in application-service: simulated together with the « applications » mock module.
export const calendarApi: CalendarApi = isMocked('applications') ? mockCalendarApi : httpCalendarApi;
