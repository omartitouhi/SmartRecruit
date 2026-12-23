import { render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { HttpError } from '../../lib/errors';
import { rememberOAuth } from '../../lib/oauth';
import { makeAccount } from '../../test/fixtures';
import { LocationProbe } from '../../test/LocationProbe';
import { OAuthCallbackPage } from './OAuthCallbackPage';

const loginWithProvider = vi.fn<AuthContextValue['loginWithProvider']>();
/** Like renderAt, in StrictMode (as in main.tsx): effects run twice and the code must still be used once. */
const show = (url: string) =>
  render(
    <StrictMode>
      <MemoryRouter initialEntries={[url]}>
        <AuthContext.Provider value={{ status: 'anonymous', account: null, loginWithProvider } as unknown as AuthContextValue}>
          <Routes>
            <Route path="/oauth/callback/:provider" element={<OAuthCallbackPage />} />
            <Route path="*" element={<LocationProbe />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </StrictMode>,
  );

beforeEach(() => {
  loginWithProvider.mockReset();
  sessionStorage.clear();
  rememberOAuth({ state: 'st', next: null, role: null });
});

describe('return from Google or LinkedIn (FE-AUTH-06)', () => {
  it('signs in with the code, once, and opens the home of the role', async () => {
    loginWithProvider.mockResolvedValue(makeAccount('RECRUITER'));
    show('/oauth/callback/google?code=c1&state=st');
    expect(screen.getByRole('status', { name: 'Chargement' })).toBeInTheDocument();
    expect(await screen.findByTestId('location')).toHaveTextContent('/recruiter');
    expect(loginWithProvider.mock.calls).toEqual([['google', 'c1', 'st']]);
  });

  it.each([
    ['/candidate/jobs/job-1', '/candidate/jobs/job-1'],
    ['//evil.example', '/candidate'],
  ])('goes back to %s only when it is a page of the application', async (next, expected) => {
    rememberOAuth({ state: 'st', next, role: null });
    loginWithProvider.mockResolvedValue(makeAccount('CANDIDATE'));
    show('/oauth/callback/linkedin?code=c1&state=st');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe(expected));
  });

  it.each([
    ['a state this tab did not create', '/oauth/callback/google?code=c1&state=other', /a expiré ou n’a pas commencé dans cet onglet/],
    ['a missing code', '/oauth/callback/google?state=st', /a expiré ou n’a pas commencé/],
    ['a missing state', '/oauth/callback/google?code=c1', /a expiré ou n’a pas commencé/],
    ['a refusal', '/oauth/callback/linkedin?error=access_denied&state=st', /La connexion avec LinkedIn a été annulée ou refusée/],
    ['an unknown provider', '/oauth/callback/github?code=c1&state=st', /Fournisseur inconnu/],
  ])('refuses %s without calling the API', async (_case, url, message) => {
    show(url);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('link', { name: 'Réessayer' })).toHaveAttribute('href', '/login');
    expect(loginWithProvider).not.toHaveBeenCalled();
  });

  it('refuses a link opened without any sign-in started here', async () => {
    sessionStorage.clear();
    show('/oauth/callback/google?code=c1&state=st');
    expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible');
    expect(loginWithProvider).not.toHaveBeenCalled();
  });

  it('offers to create an account when none has this address (404)', async () => {
    loginWithProvider.mockRejectedValue(new HttpError(404, 'Aucun compte avec cette adresse.'));
    show('/oauth/callback/google?code=c1&state=st');
    expect(await screen.findByText('Aucun compte avec cette adresse.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/register');
  });

  it('offers to try again after another failure', async () => {
    loginWithProvider.mockRejectedValue(new HttpError(503));
    show('/oauth/callback/google?code=c1&state=st');
    expect(await screen.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Réessayer' })).toHaveAttribute('href', '/login');
  });
});
