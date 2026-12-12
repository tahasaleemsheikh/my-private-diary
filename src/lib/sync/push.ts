/**
 * Daily writing reminder, delivered by the sync server as a Web Push notification.
 * The notification text is generic: the server never sees anything from the diary.
 */
import type { Reminder } from '../../../shared/api';
import { ApiError, type SyncApi } from './api';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return pushSupported() ? Notification.permission : 'unsupported';
}

/** base64url (VAPID public key) -> bytes */
export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

async function registration(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
  ]);
  if (!reg) throw new Error('Reminders need the installed app (the offline service worker is not running).');
  return reg;
}

/** Is push set up on the server? (404 when the server has no VAPID keys.) */
export async function pushConfigured(api: SyncApi): Promise<boolean> {
  try {
    await api.pushKey();
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.code === 'not_found') return false;
    throw e;
  }
}

/**
 * Asks for notification permission (if needed), subscribes this device and tells the server
 * when to remind. `api` must carry the session token.
 */
export async function enableReminder(api: SyncApi, time: string, days: number[]): Promise<void> {
  if (!pushSupported()) throw new Error('This browser cannot show reminders.');
  const { publicKey } = await api.pushKey();
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
  }
  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error('Could not set up notifications.');
  const reminder: Reminder = { time, timezone: localTimeZone(), days };
  await api.pushSubscribe({
    subscription: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
    reminder,
  });
}

/** Stops reminders on this device. */
export async function disableReminder(api: SyncApi): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api.pushUnsubscribe(sub.endpoint).catch(() => {});
  await sub.unsubscribe().catch(() => false);
}
