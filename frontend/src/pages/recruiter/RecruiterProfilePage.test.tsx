import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recruitersApi } from '../../api/recruiters';
import { HttpError } from '../../lib/errors';
import { makeAccount, makeRecruiterProfile } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { RecruiterProfilePage } from './RecruiterProfilePage';

vi.mock('../../api/recruiters', async (original) => ({
  ...(await original<typeof import('../../api/recruiters')>()),
  recruitersApi: { getMyProfile: vi.fn(), saveMyProfile: vi.fn(), get: vi.fn(), getSettings: vi.fn(), saveSettings: vi.fn() },
}));

// The « Agenda » section (FE-INT-04) is covered by CalendarConnections.test.tsx.
vi.mock('../../api/calendar', async (original) => ({
  ...(await original<typeof import('../../api/calendar')>()),
  calendarApi: { connections: async () => [], authorize: async () => '', complete: async () => ({}), disconnect: async () => undefined },
}));

const api = vi.mocked(recruitersApi);
const account = makeAccount('RECRUITER', { id: 'recruiter-id' });
const show = () => renderAt(<RecruiterProfilePage />, { route: '/recruiter/profile', account });

beforeEach(() => {
  vi.resetAllMocks();
  // The settings form has its own test.
  api.getSettings.mockReturnValue(new Promise(() => {}));
});

describe('recruiter profile (FE-COMP-08)', () => {
  it('creates the profile from an empty form, sending empty optional fields as null', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockRejectedValue(new HttpError(404));
    api.saveMyProfile.mockImplementation(async (request) => makeRecruiterProfile({ ...request }));
    show();

    expect(await screen.findByText('Profil à compléter')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Prénom/), ' Sami ');
    await user.type(screen.getByLabelText(/^Nom/), 'Haddad');
    await user.type(screen.getByLabelText('Fonction'), 'Responsable recrutement');
    await user.click(screen.getByRole('button', { name: 'Créer mon profil' }));

    await waitFor(() => expect(api.saveMyProfile).toHaveBeenCalledTimes(1));
    expect(api.saveMyProfile).toHaveBeenCalledWith({
      firstName: 'Sami',
      lastName: 'Haddad',
      photoUrl: null,
      jobTitle: 'Responsable recrutement',
      phone: null,
      linkedinUrl: null,
      bio: null,
    });
    expect(await screen.findByText('Profil créé : votre équipe le voit désormais.')).toBeInTheDocument();
  });

  it('pre-fills the saved profile, previews the photo and saves changes', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeRecruiterProfile({ photoUrl: 'https://cdn.example.com/sami.jpg', bio: 'Bonjour' }));
    api.saveMyProfile.mockImplementation(async (request) => makeRecruiterProfile({ ...request }));
    const { container } = show();

    expect(await screen.findByLabelText(/Prénom/)).toHaveValue('Sami');
    expect(screen.getByLabelText(/Téléphone/)).toHaveValue('+216 71 960 412');
    expect(container.querySelector('img.avatar')).toHaveAttribute('src', 'https://cdn.example.com/sami.jpg');

    await user.clear(screen.getByLabelText('Photo (URL)'));
    expect(container.querySelector('img.avatar')).not.toBeInTheDocument();
    expect(screen.getByText('SH')).toBeInTheDocument();

    await user.type(screen.getByLabelText('LinkedIn'), 'https://www.linkedin.com/in/sami');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(api.saveMyProfile).toHaveBeenCalledWith(
        expect.objectContaining({ photoUrl: null, linkedinUrl: 'https://www.linkedin.com/in/sami', bio: 'Bonjour' }),
      ),
    );
    expect(await screen.findByText('Profil enregistré.')).toBeInTheDocument();
  });

  it('checks mandatory names and link formats before sending, then shows server errors', async () => {
    const user = userEvent.setup();
    api.getMyProfile.mockResolvedValue(makeRecruiterProfile({ firstName: '' }));
    api.saveMyProfile.mockRejectedValue(new HttpError(400, 'Requête invalide', { jobTitle: 'La fonction ne doit pas dépasser 100 caractères' }));
    show();

    await user.type(await screen.findByLabelText('LinkedIn'), 'https://example.com/me');
    await user.type(screen.getByLabelText('Photo (URL)'), 'photo.jpg');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Le prénom est obligatoire.')).toBeInTheDocument();
    expect(screen.getByText(/Une adresse linkedin.com/)).toBeInTheDocument();
    expect(screen.getByText('Une adresse commençant par https://.')).toBeInTheDocument();
    expect(api.saveMyProfile).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Prénom/), 'Sami');
    await user.clear(screen.getByLabelText('LinkedIn'));
    await user.clear(screen.getByLabelText('Photo (URL)'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('La fonction ne doit pas dépasser 100 caractères')).toBeInTheDocument();
  });

  it('shows an error state when the profile cannot be loaded', async () => {
    api.getMyProfile.mockRejectedValue(new HttpError(503, 'Service indisponible'));
    show();
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });
});
