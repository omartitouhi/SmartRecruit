import { notificationsApi } from '../api/notifications';
import { HttpError } from './errors';

/** Account that turned the notifications on in this browser: they must not follow someone else signing in here. */
const OWNER = 'smartrecruit.push';

const bytesOf = (base64Url: string) =>
  Uint8Array.from(atob(base64Url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The service worker only exists in the built application, and push needs https (or localhost). */
async function worker() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return undefined;
  return navigator.serviceWorker.getRegistration();
}

export interface PushState {
  publicKey: string;
  enabled: boolean;
}

/** Cancels what another account left in this browser, for instance when its session expired. */
export async function forgetOtherAccount(accountId: string): Promise<void> {
  if (localStorage.getItem(OWNER) !== accountId) await disablePush();
}

/** Null when this browser or the server cannot push. */
export async function pushState(): Promise<PushState | null> {
  const registration = await worker();
  if (!registration) return null;
  const subscription = await registration.pushManager.getSubscription();
  const publicKey = await notificationsApi.pushKey();
  return publicKey ? { publicKey, enabled: Boolean(subscription) && Notification.permission === 'granted' } : null;
}

export async function enablePush(accountId: string, publicKey: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new HttpError(0, 'Votre navigateur bloque les notifications : autorisez-les dans ses réglages.');
  }
  await disablePush(); // a subscription made with another key cannot be reused
  const subscription = await (await worker())!.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(publicKey) });
  const { endpoint, keys } = subscription.toJSON();
  try {
    await notificationsApi.subscribePush({ endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth });
  } catch (err) {
    await subscription.unsubscribe();
    throw err;
  }
  localStorage.setItem(OWNER, accountId);
}

/** The server forgets the subscription by itself: the next push is answered "gone". */
export async function disablePush(): Promise<void> {
  const subscription = await (await worker())?.pushManager.getSubscription();
  await subscription?.unsubscribe();
  localStorage.removeItem(OWNER);
}
