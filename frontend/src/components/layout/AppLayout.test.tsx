import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { loadFeatureFlags } from '../../lib/featureFlags';
import { makeAccount } from '../../test/fixtures';
import { mockHttp } from '../../test/http';
import { LocationProbe } from '../../test/LocationProbe';
import type { Account } from '../../types';
import { ToastProvider } from '../ui/ToastProvider';
import { AppLayout } from './AppLayout';

vi.mock('../../lib/featureFlags', async (original) => ({
  ...(await original<typeof import('../../lib/featureFlags')>()),
  loadFeatureFlags: vi.fn(),
}));

const logout = vi.fn(async () => undefined);
/** renderAt mounts one route; the layout needs its outlet on every page. */
const show = (account: Account | null, route: string) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <AuthContext.Provider value={{ status: 'authenticated', account, logout } as unknown as AuthContextValue}>
        <ToastProvider>
          <Routes>
            <Route path="/login" element={<p>Page de connexion</p>} />
            <Route element={<AppLayout />}>
              <Route path="*" element={<LocationProbe />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
const nav = () => within(screen.getByRole('navigation', { name: 'Navigation de l’espace' }));
const account = () => screen.getByRole('button', { name: /@demo\.tn/ });

beforeEach(() => {
  logout.mockClear();
  vi.mocked(loadFeatureFlags).mockResolvedValue({});
  mockHttp((c) => (c.url?.includes('notifications') ? { data: { content: [], unreadCount: 0 } } : {}));
});

describe('AppLayout', () => {
  it.each([
    ['CANDIDATE', '/candidate', 'Mes candidatures', 'Équipe', true],
    ['RECRUITER', '/recruiter', 'CVthèque', 'Mes candidatures', false],
    ['ADMIN', '/admin', 'Journal d’audit', 'Aide', false],
  ] as const)('gives a %s the navigation of their space only', async (role, home, present, absent, assistant) => {
    show(makeAccount(role), home);
    expect(await nav().findByRole('link', { name: present })).toBeInTheDocument();
    expect(nav().queryByRole('link', { name: absent })).not.toBeInTheDocument();
    expect(nav().getByRole('link', { name: 'Tableau de bord' })).toHaveAttribute('aria-current', 'page');
    expect(Boolean(screen.queryByRole('button', { name: 'Assistant' }))).toBe(assistant);
    expect(Boolean(screen.queryByRole('button', { name: 'Copilote' }))).toBe(role === 'RECRUITER');
    fireEvent.click(account());
    expect(Boolean(document.querySelector('.account__menu a[href="/candidate/profile"]'))).toBe(role === 'CANDIDATE');
  });

  it('hides a feature switched off by the gateway (BE-OPS-18)', async () => {
    vi.mocked(loadFeatureFlags).mockResolvedValue({ 'ai-recommendation': false });
    show(makeAccount('CANDIDATE'), '/candidate');
    await waitFor(() => expect(nav().queryByRole('link', { name: 'Recommandées' })).not.toBeInTheDocument());
    expect(nav().getByRole('link', { name: 'Offres' })).toBeInTheDocument();
  });

  it('closes the mobile menu once a page is chosen', () => {
    show(makeAccount('CANDIDATE'), '/candidate');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByRole('button', { name: 'Fermer' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(nav().getByRole('link', { name: 'Événements' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/candidate/events');
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('lists the less used pages under « Plus », closed once a page is chosen', () => {
    show(makeAccount('RECRUITER'), '/recruiter');
    const plus = nav().getByRole('button', { name: 'Plus' });
    expect(plus).toHaveAttribute('data-current', 'false');
    fireEvent.click(plus);
    expect(plus).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(plus).toHaveAttribute('aria-expanded', 'false');
    expect(plus).toHaveFocus();
    fireEvent.click(plus);
    fireEvent.click(nav().getByRole('link', { name: 'Équipe' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/recruiter/team');
    expect(plus).toHaveAttribute('aria-expanded', 'false');
    expect(plus).toHaveAttribute('data-current', 'true');
  });

  it('closes the account menu with Escape (focus back on the button) and with a click outside', () => {
    show(makeAccount('RECRUITER'), '/recruiter');
    fireEvent.click(account());
    const security = screen.getByRole('link', { name: 'Sécurité' });
    security.focus();
    fireEvent.pointerDown(security);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(security).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('link', { name: 'Sécurité' })).not.toBeInTheDocument();
    expect(account()).toHaveFocus();

    fireEvent.click(account());
    fireEvent.pointerDown(document.body);
    expect(account()).toHaveAttribute('aria-expanded', 'false');
  });

  it('logs out and goes to the login page', async () => {
    show(makeAccount('ADMIN'), '/admin');
    fireEvent.click(account());
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(await screen.findByText('Page de connexion')).toBeInTheDocument();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('shows nothing without an account', () => {
    show(null, '/candidate');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
