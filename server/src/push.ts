import { sendNotification, setVapidDetails } from 'web-push';
import type { Config } from './config.ts';
import type { Db } from './db.ts';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends one push message. Throws an error with `statusCode` when the push service refuses it. */
export type PushSender = (target: PushTarget, payload: string) => Promise<void>;

/** The reminder text is generic on purpose: the server never knows anything about the diary. */
export const REMINDER_PAYLOAD = JSON.stringify({
  title: 'My Private Diary',
  body: 'Time to write about your day ✍️',
  url: './#/entry/new',
  tag: 'daily-reminder',
});

/** Minutes after the reminder time during which it may still be sent (covers a late timer tick). */
const SEND_WINDOW_MIN = 15;

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Local calendar date, minutes since midnight and weekday of instant `t` in time zone `tz`. */
export function localParts(t: number, tz: string): { date: string; minutes: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date(t));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    weekday: WEEKDAYS[get('weekday')] ?? -1,
  };
}

export function webPushSender(vapid: NonNullable<Config['vapid']>): PushSender {
  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return async (target, payload) => {
    await sendNotification(target, payload, { TTL: 4 * 3600, urgency: 'normal' });
  };
}

interface SubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  remind_time: string;
  timezone: string;
  days: string;
  last_sent_date: string | null;
}

/** Sends every reminder that is due at time `now`. Safe to call as often as you like. */
export async function runReminders(db: Db, now: number, send: PushSender): Promise<{ sent: number; removed: number }> {
  const subs = await db.query<SubRow>(
    `SELECT p.endpoint, p.p256dh, p.auth, p.remind_time, p.timezone, p.days, p.last_sent_date
       FROM push_subscriptions p JOIN users u ON u.id = p.user_id
      WHERE u.premium_until > $1 OR u.trial_ends_at > $1`,
    [now],
  );
  let sent = 0;
  let removed = 0;
  for (const s of subs) {
    let local: ReturnType<typeof localParts>;
    try {
      local = localParts(now, s.timezone);
    } catch {
      continue;
    }
    const days = s.days.split(',').map(Number);
    if (!days.includes(local.weekday) || s.last_sent_date === local.date) continue;
    const [h, m] = s.remind_time.split(':').map(Number);
    const late = local.minutes - (h * 60 + m);
    if (late < 0 || late >= SEND_WINDOW_MIN) continue;
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, REMINDER_PAYLOAD);
      await db.query('UPDATE push_subscriptions SET last_sent_date = $1 WHERE endpoint = $2', [local.date, s.endpoint]);
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // The browser dropped the subscription (app uninstalled or permission removed).
        await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [s.endpoint]);
        removed++;
      } else {
        let host = 'push service';
        try {
          host = new URL(s.endpoint).host;
        } catch {
          /* ignore */
        }
        console.warn(`Reminder could not be sent via ${host} (status ${status ?? 'unknown'})`);
      }
    }
  }
  return { sent, removed };
}

export function startScheduler(
  db: Db,
  send: PushSender,
  opts: { intervalMs?: number; now?: () => number } = {},
): { stop(): void } {
  const now = opts.now ?? Date.now;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runReminders(db, now(), send);
    } catch (e) {
      console.error('Reminder run failed:', e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), opts.intervalMs ?? 60_000);
  timer.unref?.();
  void tick();
  return { stop: () => clearInterval(timer) };
}
