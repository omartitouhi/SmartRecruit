import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarApi, openAuthorizationUrl } from '../../api/calendar';
import { HttpError } from '../../lib/errors';
import { makeAccount } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import type { CalendarConnection } from '../../types';
import { CalendarConnections } from './CalendarConnections';

vi.mock('../../api/calendar', async (original) => ({
  ...(await original<typeof import('../../api/calendar')>()),
  calendarApi: { connections: vi.fn(), authorize: vi.fn(), complete: vi.fn(), disconnect: vi.fn() },
}));

const api = vi.mocked(calendarApi);
const account = makeAccount('RECRUITER', { id: 'recruiter-id' });
const show = () => renderAt(<CalendarConnections />, { route: '/recruiter/profile', account });

const google = (patch: Partial<CalendarConnection> = {}): CalendarConnection => ({
  provider: 'google', label: 'Google Agenda', configured: true, status: 'DISCONNECTED', accountEmail: null, connectedAt: null, ...patch,
});
const outlook = (patch: Partial<CalendarConnection> = {}): CalendarConnection => ({
  provider: 'outlook', label: 'Outlook', configured: true, status: 'DISCONNECTED', accountEmail: null, connectedAt: null, ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe('calendar connections (FE-INT-04)', () => {
  it('offers to connect each configured provider and disables the unconfigured ones', async () => {
    api.connections.mockResolvedValue([google(), outlook({ configured: false, status: 'UNAVAILABLE' })]);
    show();

    const googleRow = await screen.findByRole('listitem', { name: 'Google Agenda' });
    expect(within(googleRow).getByText('Non connecté')).toBeInTheDocument();
    expect(within(googleRow).getByRole('button', { name: 'Connecter Google Agenda' })).toBeEnabled();
    const outlookRow = screen.getByRole('listitem', { name: 'Outlook' });
    expect(within(outlookRow).getByText('Non configuré')).toBeInTheDocument();
    expect(within(outlookRow).getByRole('button', { name: 'Connecter Outlook' })).toBeDisabled();
  });

  it('follows the authorization URL (an in-app path in demo mode)', async () => {
    const user = userEvent.setup();
    api.connections.mockResolvedValue([google(), outlook()]);
    api.authorize.mockResolvedValue('/recruiter/calendar/callback/outlook?code=mock-code&state=s1');
    show();

    await user.click(await screen.findByRole('button', { name: 'Connecter Outlook' }));

    expect(api.authorize).toHaveBeenCalledWith('outlook');
    expect(await screen.findByTestId('location')).toHaveTextContent('/recruiter/calendar/callback/outlook?code=mock-code&state=s1');
  });

  it('sends the browser to an external provider page', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const navigate = vi.fn();
    openAuthorizationUrl('https://accounts.google.com/o/oauth2/v2/auth?x=1', navigate);
    expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1');
    expect(navigate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('shows why the authorization could not start', async () => {
    const user = userEvent.setup();
    api.connections.mockResolvedValue([google(), outlook()]);
    api.authorize.mockRejectedValue(new HttpError(503, 'Google Agenda n’est pas configuré sur ce serveur'));
    show();

    await user.click(await screen.findByRole('button', { name: 'Connecter Google Agenda' }));

    expect(await screen.findByText('Google Agenda n’est pas configuré sur ce serveur')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connecter Google Agenda' })).toBeEnabled();
  });

  it('shows the connected account and disconnects it', async () => {
    const user = userEvent.setup();
    api.connections.mockResolvedValue([
      google({ status: 'CONNECTED', accountEmail: 'rh@acme.tn', connectedAt: '2026-12-01T10:00:00Z' }),
      outlook(),
    ]);
    api.disconnect.mockResolvedValue(undefined);
    show();

    const row = await screen.findByRole('listitem', { name: 'Google Agenda' });
    expect(within(row).getByText('Connecté')).toBeInTheDocument();
    expect(within(row).getByText(/rh@acme\.tn · depuis le/)).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Déconnecter' }));

    await waitFor(() => expect(api.disconnect).toHaveBeenCalledWith('google'));
    expect(await screen.findByText('Google Agenda déconnecté.')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Connecter Google Agenda' })).toBeInTheDocument();
  });

  it('warns when a calendar must be reconnected', async () => {
    const user = userEvent.setup();
    api.connections.mockResolvedValue([google(), outlook({ status: 'NEEDS_RECONNECT', accountEmail: 'rh@contoso.tn' })]);
    api.authorize.mockResolvedValue('/recruiter/calendar/callback/outlook?code=c&state=s');
    show();

    const row = await screen.findByRole('listitem', { name: 'Outlook' });
    expect(within(row).getByText('À reconnecter')).toBeInTheDocument();
    expect(within(row).getByText(/reconnectez l’agenda/)).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Reconnecter' }));
    expect(api.authorize).toHaveBeenCalledWith('outlook');
  });

  it('reports a failed disconnection', async () => {
    const user = userEvent.setup();
    api.connections.mockResolvedValue([google({ status: 'NEEDS_RECONNECT' }), outlook()]);
    api.disconnect.mockRejectedValue(new HttpError(500, 'Erreur serveur'));
    show();

    await user.click(await screen.findByRole('button', { name: 'Déconnecter' }));

    expect(await screen.findByText('Erreur serveur')).toBeInTheDocument();
  });

  it('lets the recruiter retry when the list cannot be loaded', async () => {
    api.connections.mockRejectedValue(new HttpError(503, 'application-service indisponible'));
    show();
    expect(await screen.findByText('application-service indisponible')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });
});
