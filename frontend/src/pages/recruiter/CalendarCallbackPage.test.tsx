import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarApi } from '../../api/calendar';
import { HttpError } from '../../lib/errors';
import { makeAccount } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { CalendarCallbackPage } from './CalendarCallbackPage';

vi.mock('../../api/calendar', async (original) => ({
  ...(await original<typeof import('../../api/calendar')>()),
  calendarApi: { connections: vi.fn(), authorize: vi.fn(), complete: vi.fn(), disconnect: vi.fn() },
}));

const api = vi.mocked(calendarApi);
const account = makeAccount('RECRUITER', { id: 'recruiter-id' });
const show = (route: string) =>
  renderAt(<CalendarCallbackPage />, { route, path: '/recruiter/calendar/callback/:provider', account });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('calendar OAuth callback (FE-INT-04)', () => {
  it('hands the code and state to the backend once, then returns to the profile', async () => {
    api.complete.mockResolvedValue({
      provider: 'google', label: 'Google Agenda', configured: true, status: 'CONNECTED', accountEmail: 'rh@acme.tn', connectedAt: null,
    });
    show('/recruiter/calendar/callback/google?code=4%2F0Ab&state=st-1');

    expect(await screen.findByTestId('location')).toHaveTextContent('/recruiter/profile');
    expect(api.complete).toHaveBeenCalledTimes(1);
    expect(api.complete).toHaveBeenCalledWith('google', '4/0Ab', 'st-1');
  });

  it('explains a refused or expired authorization', async () => {
    api.complete.mockRejectedValue(new HttpError(400, 'Autorisation expirée ou invalide : relancez la connexion de l’agenda'));
    show('/recruiter/calendar/callback/outlook?code=c&state=old');

    expect(await screen.findByText(/Autorisation expirée ou invalide/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour à mon profil' })).toHaveAttribute('href', '/recruiter/profile');
  });

  it('does not call the backend when the recruiter denied access', async () => {
    show('/recruiter/calendar/callback/google?error=access_denied&state=s');
    expect(await screen.findByText(/Vous avez refusé l’accès/)).toBeInTheDocument();
    expect(api.complete).not.toHaveBeenCalled();
  });

  it('reports a provider error, a missing code and an unknown provider', async () => {
    const first = show('/recruiter/calendar/callback/outlook?error=server_error');
    expect(await screen.findByText('Outlook a refusé la connexion.')).toBeInTheDocument();
    first.unmount();

    const second = show('/recruiter/calendar/callback/google?state=s');
    expect(await screen.findByText(/lien de retour est incomplet/)).toBeInTheDocument();
    second.unmount();

    show('/recruiter/calendar/callback/yahoo?code=c&state=s');
    expect(await screen.findByText('Agenda inconnu.')).toBeInTheDocument();
    await waitFor(() => expect(api.complete).not.toHaveBeenCalled());
  });
});
