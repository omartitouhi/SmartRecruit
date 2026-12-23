import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disablePush, forgetOtherAccount } from '../../lib/push';
import { mockHttp, sentBody } from '../../test/http';
import { PushToggle } from './PushToggle';

const KEYS = { p256dh: 'browser-key', auth: 'browser-secret' };
let subscription: { unsubscribe: ReturnType<typeof vi.fn>; toJSON: () => object } | null;
let subscribe: ReturnType<typeof vi.fn>;
let answer: { status?: number; data?: unknown };
let publicKey: string | null;
let calls: ReturnType<typeof mockHttp>;

const newSubscription = () => ({
  unsubscribe: vi.fn(async () => {
    subscription = null;
    return true;
  }),
  toJSON: () => ({ endpoint: 'https://push.example/1', keys: KEYS }),
});
const allow = (permission: NotificationPermission) =>
  vi.stubGlobal('Notification', { permission, requestPermission: vi.fn().mockResolvedValue(permission) });
const box = () => screen.findByRole('checkbox', { name: /Recevoir aussi sur cet appareil/ });

beforeEach(() => {
  localStorage.clear();
  subscription = null;
  answer = { status: 204 };
  publicKey = 'AQID-_8';
  subscribe = vi.fn(async () => (subscription = newSubscription()));
  const registration = { pushManager: { getSubscription: async () => subscription, subscribe } };
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration } });
  allow('granted');
  calls = mockHttp((c) => (c.method === 'get' ? { data: { publicKey } } : answer));
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.unstubAllGlobals();
});

describe('push on this device (BE-NOTIF-03)', () => {
  it('subscribes the browser with the key of the server, then cancels', async () => {
    render(<PushToggle accountId="a1" />);
    await userEvent.click(await box());
    await waitFor(async () => expect(await box()).toBeChecked());
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3, 251, 255]) });
    expect(sentBody(calls.find((c) => c.method === 'post')!)).toEqual({ endpoint: 'https://push.example/1', ...KEYS });

    await userEvent.click(await box());
    await waitFor(async () => expect(await box()).not.toBeChecked());
    expect(subscription).toBeNull();
  });

  it('says when the browser refuses, and keeps nothing when the server does', async () => {
    allow('denied');
    render(<PushToggle accountId="a1" />);
    await userEvent.click(await box());
    expect(await screen.findByRole('alert')).toHaveTextContent('Votre navigateur bloque les notifications');
    expect(subscribe).not.toHaveBeenCalled();

    allow('granted');
    answer = { status: 400, data: { message: 'Abonnement push invalide' } };
    await userEvent.click(await box());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Abonnement push invalide'));
    expect(subscription).toBeNull();
    expect(await box()).not.toBeChecked();
  });

  it('cancels the subscription left by another account only', async () => {
    subscription = newSubscription();
    localStorage.setItem('smartrecruit.push', 'someone-else');
    await forgetOtherAccount('a1');
    expect(subscription).toBeNull();

    subscription = newSubscription();
    localStorage.setItem('smartrecruit.push', 'a1');
    await forgetOtherAccount('a1');
    render(<PushToggle accountId="a1" />);
    expect(await box()).toBeChecked();
  });

  it('shows nothing when the server or the browser cannot push', async () => {
    publicKey = null;
    const { unmount } = render(<PushToggle accountId="a1" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    unmount();

    Reflect.deleteProperty(navigator, 'serviceWorker');
    render(<PushToggle accountId="a1" />);
    await disablePush(); // nothing to cancel, no error
    expect(calls).toHaveLength(1);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
