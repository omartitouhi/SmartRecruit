import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '../../api/auth';
import { HttpError } from '../../lib/errors';
import { makeAccount } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { EmailVerificationBanner } from './EmailVerificationBanner';

vi.mock('../../api/auth', () => ({
  authApi: { resendVerification: vi.fn() },
}));

describe('EmailVerificationBanner (FE-AUTH-07)', () => {
  beforeEach(() => {
    vi.mocked(authApi.resendVerification).mockReset().mockResolvedValue();
  });

  it('stays hidden for a verified account or an account without the flag', () => {
    renderAt(<EmailVerificationBanner />, { account: makeAccount('CANDIDATE', { emailVerified: true }) });
    expect(screen.queryByText('Confirmez votre adresse e-mail')).not.toBeInTheDocument();
    renderAt(<EmailVerificationBanner />, { account: makeAccount('RECRUITER') });
    expect(screen.queryByText('Confirmez votre adresse e-mail')).not.toBeInTheDocument();
  });

  it('resends the link to the account email', async () => {
    renderAt(<EmailVerificationBanner />, { account: makeAccount('CANDIDATE', { emailVerified: false }) });
    expect(screen.getByText('Confirmez votre adresse e-mail')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer l’e-mail' }));

    expect(authApi.resendVerification).toHaveBeenCalledWith('candidate@demo.tn');
    expect(await screen.findByText(/Un nouveau lien vient d’être envoyé/)).toBeInTheDocument();
  });

  it('reloads the account when the server says it is already verified, and shows other errors', async () => {
    vi.mocked(authApi.resendVerification).mockRejectedValueOnce(new HttpError(409, 'Votre adresse e-mail est déjà vérifiée'));
    const { auth } = renderAt(<EmailVerificationBanner />, { account: makeAccount('RECRUITER', { emailVerified: false }) });
    vi.mocked(auth.reloadAccount).mockResolvedValue(makeAccount('RECRUITER', { emailVerified: true }));

    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer l’e-mail' }));
    await waitFor(() => expect(auth.reloadAccount).toHaveBeenCalled());

    vi.mocked(authApi.resendVerification).mockRejectedValueOnce(new HttpError(503, 'Service indisponible'));
    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer l’e-mail' }));
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
  });

  it('checks again on demand and explains when the address is still not confirmed', async () => {
    const { auth } = renderAt(<EmailVerificationBanner />, { account: makeAccount('CANDIDATE', { emailVerified: false }) });
    vi.mocked(auth.reloadAccount).mockResolvedValue(makeAccount('CANDIDATE', { emailVerified: false }));

    await userEvent.click(screen.getByRole('button', { name: 'J’ai confirmé' }));

    expect(await screen.findByText(/pas encore confirmée/)).toBeInTheDocument();
  });
});
