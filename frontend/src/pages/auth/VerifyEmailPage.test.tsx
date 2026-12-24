import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../../api/auth';
import { HttpError } from '../../lib/errors';
import { makeAccount } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { VerifyEmailPage } from './VerifyEmailPage';

vi.mock('../../api/auth', () => ({
  authApi: { verifyEmail: vi.fn(), resendVerification: vi.fn() },
}));

const at = (token: string | null) => (token === null ? '/verify-email' : `/verify-email?token=${token}`);

describe('VerifyEmailPage (FE-AUTH-07)', () => {
  beforeEach(() => {
    vi.mocked(authApi.verifyEmail).mockReset().mockResolvedValue();
    vi.mocked(authApi.resendVerification).mockReset().mockResolvedValue();
  });

  it('confirms the address once and invites a visitor to sign in', async () => {
    renderAt(<VerifyEmailPage />, { route: at('ok-1') });

    expect(await screen.findByText('Adresse e-mail confirmée')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/login');
    expect(authApi.verifyEmail).toHaveBeenCalledTimes(1);
    expect(authApi.verifyEmail).toHaveBeenCalledWith('ok-1');
  });

  it('refreshes the session of a signed-in user and links to their space', async () => {
    const { auth } = renderAt(<VerifyEmailPage />, { route: at('ok-2'), account: makeAccount('RECRUITER', { emailVerified: false }) });
    vi.mocked(auth.reloadAccount).mockResolvedValue(makeAccount('RECRUITER', { emailVerified: true }));

    expect(await screen.findByRole('link', { name: 'Accéder à mon espace' })).toHaveAttribute('href', '/recruiter');
    await waitFor(() => expect(auth.reloadAccount).toHaveBeenCalled());
  });

  it('explains an expired or used link and resends a new one for the typed address', async () => {
    vi.mocked(authApi.verifyEmail).mockRejectedValue(new HttpError(410, 'Ce lien de vérification a expiré. Demandez-en un nouveau.'));
    renderAt(<VerifyEmailPage />, { route: at('old') });

    expect(await screen.findByText('Lien expiré ou déjà utilisé')).toBeInTheDocument();
    expect(screen.getByText(/a expiré/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer le lien de confirmation' }));
    expect(await screen.findByText('Renseignez votre adresse e-mail.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'sami@demo.tn');
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer le lien de confirmation' }));

    expect(authApi.resendVerification).toHaveBeenCalledWith('sami@demo.tn');
    expect(await screen.findByText('Vérifiez votre boîte mail')).toBeInTheDocument();
  });

  it('resends for the signed-in account and handles an address already verified', async () => {
    vi.mocked(authApi.verifyEmail).mockRejectedValue(new HttpError(400, 'Lien de vérification invalide'));
    vi.mocked(authApi.resendVerification).mockRejectedValue(new HttpError(409, 'Votre adresse e-mail est déjà vérifiée'));
    renderAt(<VerifyEmailPage />, { route: at('bad'), account: makeAccount('CANDIDATE', { emailVerified: false }) });

    expect(await screen.findByText('Lien invalide')).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer le lien de confirmation' }));

    expect(authApi.resendVerification).toHaveBeenCalledWith('candidate@demo.tn');
    expect(await screen.findByText('Adresse déjà confirmée')).toBeInTheDocument();
  });

  it('asks for a new link when the token is missing', async () => {
    renderAt(<VerifyEmailPage />, { route: at(null) });
    expect(screen.getByText('Lien incomplet')).toBeInTheDocument();
    expect(authApi.verifyEmail).not.toHaveBeenCalled();
  });

  it('reports an unexpected failure', async () => {
    vi.mocked(authApi.verifyEmail).mockRejectedValue(new HttpError(503, 'Service indisponible'));
    renderAt(<VerifyEmailPage />, { route: at('down') });
    expect(await screen.findByText(/n’a pas abouti : Service indisponible/)).toBeInTheDocument();
  });
});
