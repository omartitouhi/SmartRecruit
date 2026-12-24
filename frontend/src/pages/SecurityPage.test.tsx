import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../lib/download';
import { makeAccount } from '../test/fixtures';
import { mockHttp, sentBody } from '../test/http';
import { renderAt } from '../test/render';
import type { Session } from '../types';
import { SecurityPage } from './SecurityPage';

vi.mock('../lib/download', () => ({ downloadBlob: vi.fn() }));

const CHROME = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0';
const session = (overrides: Partial<Session>): Session => ({
  id: 's1', userAgent: CHROME, ip: '41.226.0.1', startedAt: '2026-10-01T09:00:00Z', lastSeenAt: '2026-10-02T09:00:00Z', current: false, ...overrides,
});

let replies: Record<string, { status?: number; data?: unknown }>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = () => renderAt(<SecurityPage />, { route: '/security', account: makeAccount('CANDIDATE') });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.mocked(downloadBlob).mockClear();
  replies = {
    'get /auth/2fa': { data: { enabled: false, backupCodesLeft: 0 } },
    'get /auth/sessions': { data: [session({ id: 'here', current: true })] },
  };
  calls = mockHttp((c) => replies[`${c.method} ${c.url}`]);
});
afterEach(() => vi.restoreAllMocks());

describe('two-factor authentication (FE-AUTH-07)', () => {
  it('turns it on: secret, 6-digit code, then backup codes to download', async () => {
    replies['post /auth/2fa/setup'] = { data: { secret: 'ABCDEFGHIJ', otpauthUrl: 'otpauth://totp/x?secret=ABCDEFGHIJ' } };
    replies['post /auth/2fa/enable'] = { data: { backupCodes: ['aaaa-1111', 'bbbb-2222', 'cccc-3333'] } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Activer la double authentification' }));
    expect(await screen.findByRole('img', { name: /QR code/ })).toBeInTheDocument();
    expect(screen.getByText('ABCD EFGH IJ')).toBeInTheDocument();

    type('Code à 6 chiffres', '12a');
    click('Activer');
    expect(await screen.findByText('Saisissez les 6 chiffres affichés par l’application.')).toBeInTheDocument();
    expect(sent('post', '/auth/2fa/enable')).toHaveLength(0);

    type('Code à 6 chiffres', '123 456');
    click('Activer');
    expect(await screen.findByText('Double authentification activée.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/auth/2fa/enable')[0])).toEqual({ code: '123456' });
    expect(screen.getByText('bbbb-2222')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText(/3 codes de secours restants/)).toBeInTheDocument();

    click('Télécharger');
    const [name, blob] = vi.mocked(downloadBlob).mock.calls[0];
    expect(name).toBe('smartrecruit-codes-de-secours.txt');
    expect(blob.size).toBe('aaaa-1111\nbbbb-2222\ncccc-3333'.length);
  });

  it('shows a refused code under the field, and Annuler forgets it', async () => {
    replies['post /auth/2fa/setup'] = { data: { secret: 'ABCD', otpauthUrl: 'otpauth://totp/x' } };
    replies['post /auth/2fa/enable'] = { status: 400, data: { message: 'Code incorrect.' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Activer la double authentification' }));
    await screen.findByLabelText('Code à 6 chiffres');
    type('Code à 6 chiffres', '000000');
    click('Activer');
    expect(await screen.findByText('Code incorrect.')).toBeInTheDocument();
    click('Annuler');
    expect(screen.queryByText('Code incorrect.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activer la double authentification' })).toBeEnabled();
  });

  it('says when the setup cannot start', async () => {
    replies['post /auth/2fa/setup'] = { status: 503 };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Activer la double authentification' }));
    expect(await screen.findByText('Ce service est momentanément indisponible.')).toBeInTheDocument();
  });

  it('turns it off only with the password', async () => {
    replies['get /auth/2fa'] = { data: { enabled: true, backupCodesLeft: 1 } };
    replies['post /auth/2fa/disable'] = { status: 400, data: { message: 'Mot de passe incorrect.' } };
    show();
    expect(await screen.findByText(/1 code de secours restant\..*désactivez puis réactivez/)).toBeInTheDocument();
    click('Désactiver');
    click('Désactiver');
    expect(await screen.findByText('Saisissez votre mot de passe.')).toBeInTheDocument();
    expect(sent('post', '/auth/2fa/disable')).toHaveLength(0);

    type('Votre mot de passe', 'wrong');
    click('Désactiver');
    expect(await screen.findByText('Mot de passe incorrect.')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();

    replies['post /auth/2fa/disable'] = {};
    type('Votre mot de passe', 'secret123');
    click('Désactiver');
    expect(await screen.findByText('Double authentification désactivée.')).toBeInTheDocument();
    expect(sentBody(sent('post', '/auth/2fa/disable')[1])).toEqual({ password: 'secret123' });
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
  });

  it('does not advise new backup codes while enough are left', async () => {
    replies['get /auth/2fa'] = { data: { enabled: true, backupCodesLeft: 8 } };
    show();
    expect(await screen.findByText('8 codes de secours restants.')).toBeInTheDocument();
  });

  it('offers a retry when the state cannot be read', async () => {
    replies['get /auth/2fa'] = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    expect(screen.queryByRole('button', { name: /double authentification/ })).not.toBeInTheDocument();
    replies['get /auth/2fa'] = { data: { enabled: false, backupCodesLeft: 0 } };
    fireEvent.click(retry);
    expect(await screen.findByRole('button', { name: 'Activer la double authentification' })).toBeInTheDocument();
  });
});

describe('connected devices (FE-AUTH-08)', () => {
  const others = [
    session({ id: 'here', current: true }),
    session({ id: 'linux', userAgent: FIREFOX, ip: null }),
    session({ id: 'unknown', userAgent: null }),
  ];

  it('marks this device and disconnects another one after a confirmation', async () => {
    replies['get /auth/sessions'] = { data: others };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    show();
    const here = (await screen.findByText('Cet appareil')).closest('li') as HTMLElement;
    expect(here).toHaveTextContent('Chrome sur Windows');
    expect(here).toHaveTextContent('41.226.0.1');
    expect(within(here).getByRole('button')).toHaveTextContent('Se déconnecter');

    click('Déconnecter Firefox sur Linux');
    expect(confirm).toHaveBeenCalledWith('Déconnecter Firefox sur Linux ?');
    expect(sent('delete', '/auth/sessions/linux')).toHaveLength(0);

    confirm.mockReturnValue(true);
    click('Déconnecter Firefox sur Linux');
    expect(await screen.findByText('Appareil déconnecté.')).toBeInTheDocument();
    expect(sent('delete', '/auth/sessions/linux')).toHaveLength(1);
    expect(screen.queryByText('Firefox sur Linux')).not.toBeInTheDocument();
    expect(screen.getByText('Appareil inconnu')).toBeInTheDocument();
  });

  it('disconnects all the others at once and keeps this one', async () => {
    replies['get /auth/sessions'] = { data: others };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter les autres appareils' }));
    expect(sent('delete', '/auth/sessions')).toHaveLength(0);
    confirm.mockReturnValue(true);
    click('Déconnecter les autres appareils');
    expect(await screen.findByText('Autres appareils déconnectés.')).toBeInTheDocument();
    expect(sent('delete', '/auth/sessions')).toHaveLength(1);
    expect(screen.getByText('Cet appareil')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Déconnecter/ })).not.toBeInTheDocument();
  });

  it('keeps the device in the list when the call fails', async () => {
    replies['get /auth/sessions'] = { data: others };
    replies['delete /auth/sessions/linux'] = { status: 503 };
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter Firefox sur Linux' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('momentanément indisponible');
    expect(screen.getByRole('button', { name: 'Déconnecter Firefox sur Linux' })).toBeEnabled();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    replies['get /auth/sessions'] = { status: 500 };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(sent('get', '/auth/sessions')).toHaveLength(2));
  });
});
