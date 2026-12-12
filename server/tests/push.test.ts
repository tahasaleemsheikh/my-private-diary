import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REMINDER_PAYLOAD, localParts, runReminders, type PushSender, type PushTarget } from '../src/push.ts';
import { call, createTestServer, json, register, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

const sub = (n: number) => ({
  endpoint: `https://push.example.com/send/${n}`,
  keys: { p256dh: 'BPublicKey' + n, auth: 'auth' + n },
});

// 2026-01-15 is a Thursday. 09:00 in Karachi (UTC+5) is 04:00 UTC.
const KARACHI_9AM = Date.UTC(2026, 0, 15, 4, 0, 0);
const MIN = 60_000;

function recorder(fail?: (t: PushTarget) => number | null): { send: PushSender; sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    send: async (t, payload) => {
      const status = fail?.(t) ?? null;
      if (status) throw Object.assign(new Error('push failed'), { statusCode: status });
      expect(payload).toBe(REMINDER_PAYLOAD);
      sent.push(t.endpoint);
    },
  };
}

describe('push endpoints', () => {
  it('gives the public key', async () => {
    expect(await json(await call(s, 'GET', '/push/key'))).toEqual({ publicKey: 'BTestVapidPublicKey' });
  });

  it('is off without VAPID keys', async () => {
    const off = await createTestServer({ config: { vapid: null } });
    try {
      expect((await off.fetch('http://localhost/api/v1/push/key')).status).toBe(404);
    } finally {
      await off.close();
    }
  });

  it('validates subscriptions', async () => {
    const r = await register(s);
    const good = { time: '09:00', timezone: 'Asia/Karachi', days: [1, 2, 3, 4, 5] };
    const bad = async (body: unknown) => (await call(s, 'POST', '/push/subscribe', { token: r.token, body })).status;
    expect(await bad({ subscription: { ...sub(1), endpoint: 'http://insecure.example/x' }, reminder: good })).toBe(400);
    expect(await bad({ subscription: sub(1), reminder: { ...good, time: '9am' } })).toBe(400);
    expect(await bad({ subscription: sub(1), reminder: { ...good, timezone: 'Mars/Olympus' } })).toBe(400);
    expect(await bad({ subscription: sub(1), reminder: { ...good, days: [] } })).toBe(400);
    expect(await bad({ subscription: sub(1), reminder: { ...good, days: [7] } })).toBe(400);
    expect(await bad({ subscription: sub(1), reminder: good })).toBe(204);
    expect((await call(s, 'POST', '/push/subscribe', { body: { subscription: sub(1), reminder: good } })).status).toBe(401);
  });
});

describe('local time', () => {
  it('works out the local date, time and weekday', () => {
    expect(localParts(KARACHI_9AM, 'Asia/Karachi')).toEqual({ date: '2026-01-15', minutes: 9 * 60, weekday: 4 });
    // Same instant is still Wednesday evening in New York.
    expect(localParts(KARACHI_9AM, 'America/New_York')).toEqual({ date: '2026-01-14', minutes: 23 * 60, weekday: 3 });
  });
});

describe('reminder scheduler', () => {
  it('sends once at the reminder time on chosen days, and removes dead subscriptions', async () => {
    const srv = await createTestServer({ start: KARACHI_9AM - 3 * 86_400_000 });
    try {
      const a = await register(srv);
      const b = await register(srv);
      const subscribe = (token: string, n: number, days: number[]) =>
        call(srv, 'POST', '/push/subscribe', {
          token,
          body: { subscription: sub(n), reminder: { time: '09:00', timezone: 'Asia/Karachi', days } },
        });
      expect((await subscribe(a.token, 1, [4])).status).toBe(204); // Thursdays
      expect((await subscribe(a.token, 2, [5])).status).toBe(204); // Fridays only
      expect((await subscribe(b.token, 3, [0, 1, 2, 3, 4, 5, 6])).status).toBe(204);

      const rec = recorder((t) => (t.endpoint.endsWith('/3') ? 410 : null));

      expect((await runReminders(srv.db, KARACHI_9AM - MIN, rec.send)).sent).toBe(0); // 08:59
      const at9 = await runReminders(srv.db, KARACHI_9AM, rec.send);
      expect(rec.sent).toEqual([sub(1).endpoint]);
      expect(at9).toEqual({ sent: 1, removed: 1 });

      // Not twice on the same day, even within the window.
      await runReminders(srv.db, KARACHI_9AM + 5 * MIN, rec.send);
      expect(rec.sent).toHaveLength(1);

      // The dead subscription is gone.
      const left = await srv.db.query<{ endpoint: string }>('SELECT endpoint FROM push_subscriptions ORDER BY endpoint');
      expect(left.map((r) => r.endpoint)).toEqual([sub(1).endpoint, sub(2).endpoint]);

      // Next Thursday it is sent again; too late in the day it is skipped.
      await runReminders(srv.db, KARACHI_9AM + 7 * 86_400_000 + 30 * MIN, rec.send);
      expect(rec.sent).toHaveLength(1);
      await runReminders(srv.db, KARACHI_9AM + 7 * 86_400_000 + 2 * MIN, rec.send);
      expect(rec.sent).toHaveLength(2);

      // Friday's subscription fires on Friday.
      await runReminders(srv.db, KARACHI_9AM + 86_400_000, rec.send);
      expect(rec.sent[2]).toBe(sub(2).endpoint);
    } finally {
      await srv.close();
    }
  });

  it('reminds every account that turned them on, however old it is', async () => {
    const srv = await createTestServer({ start: KARACHI_9AM - 400 * 86_400_000 });
    try {
      const a = await register(srv);
      await call(srv, 'POST', '/push/subscribe', {
        token: a.token,
        body: { subscription: sub(9), reminder: { time: '09:00', timezone: 'Asia/Karachi', days: [4] } },
      });
      const rec = recorder();
      expect((await runReminders(srv.db, KARACHI_9AM, rec.send)).sent).toBe(1);
      expect(rec.sent).toEqual([sub(9).endpoint]);
    } finally {
      await srv.close();
    }
  });

  it('unsubscribes', async () => {
    const r = await register(s);
    await call(s, 'POST', '/push/subscribe', {
      token: r.token,
      body: { subscription: sub(50), reminder: { time: '21:30', timezone: 'Europe/London', days: [0] } },
    });
    expect((await call(s, 'POST', '/push/unsubscribe', { token: r.token, body: { endpoint: sub(50).endpoint } })).status).toBe(204);
    const rows = await s.db.query('SELECT 1 FROM push_subscriptions WHERE endpoint = $1', [sub(50).endpoint]);
    expect(rows).toHaveLength(0);
  });
});
