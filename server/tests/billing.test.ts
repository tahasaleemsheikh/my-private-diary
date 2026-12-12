import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, createTestServer, item, json, register, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

const DAY = 86_400_000;
const admin = { authorization: 'Bearer test-admin' };

async function makeCodes(days: number, count: number): Promise<string[]> {
  const res = await call(s, 'POST', '/admin/codes', { headers: admin, body: { days, count } });
  expect(res.status).toBe(200);
  return (await json(res)).codes;
}

describe('plans', () => {
  it('lists plans, the checkout link and the trial length', async () => {
    const body = await json(await call(s, 'GET', '/billing/plans'));
    expect(body).toEqual({
      plans: [
        { id: 'monthly', name: 'Monthly', price: '$2.99 / month', days: 30 },
        { id: 'yearly', name: 'Yearly', price: '$19.99 / year', days: 365 },
      ],
      checkoutUrl: 'https://example.com/buy',
      trialDays: 14,
    });
  });
});

describe('admin', () => {
  it('needs the admin token', async () => {
    expect((await call(s, 'POST', '/admin/codes', { body: { days: 30, count: 1 } })).status).toBe(401);
    expect((await call(s, 'GET', '/admin/stats', { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
    const r = await register(s);
    expect((await call(s, 'GET', '/admin/stats', { token: r.token })).status).toBe(401);
  });

  it('is switched off when no admin token is configured', async () => {
    const off = await createTestServer({ config: { adminToken: null } });
    try {
      const res = await off.fetch('http://localhost/api/v1/admin/stats', { headers: admin });
      expect(res.status).toBe(404);
    } finally {
      await off.close();
    }
  });

  it('creates unique codes in the expected format', async () => {
    const codes = await makeCodes(30, 20);
    expect(codes).toHaveLength(20);
    expect(new Set(codes).size).toBe(20);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await call(s, 'POST', '/admin/codes', { headers: admin, body: { days: 0, count: 1 } })).status).toBe(400);
  });

  it('reports stats', async () => {
    const r = await register(s);
    await call(s, 'POST', '/sync/push', { token: r.token, body: { items: [item('i', 1)] } });
    const stats = await json(await call(s, 'GET', '/admin/stats', { headers: admin }));
    expect(stats.users).toBeGreaterThanOrEqual(1);
    expect(stats.trial).toBeGreaterThanOrEqual(1);
    expect(stats.items).toBeGreaterThanOrEqual(1);
    expect(typeof stats.blobsBytes).toBe('number');
  });
});

describe('redeeming codes', () => {
  it('turns on Premium, once per code', async () => {
    const [code] = await makeCodes(30, 1);
    const r = await register(s);
    const res = await call(s, 'POST', '/billing/redeem', { token: r.token, body: { code: code.toLowerCase().replace(/-/g, ' ') } });
    expect(res.status).toBe(200);
    const { user } = await json(res);
    expect(user).toMatchObject({ plan: 'premium', syncEnabled: true });
    expect(user.premiumUntil).toBe(s.clock.now() + 30 * DAY);

    const other = await register(s);
    const reuse = await call(s, 'POST', '/billing/redeem', { token: other.token, body: { code } });
    expect(reuse.status).toBe(404);
    expect((await json(reuse)).code).toBe('not_found');
  });

  it('rejects unknown codes and needs sign-in', async () => {
    const r = await register(s);
    expect((await call(s, 'POST', '/billing/redeem', { token: r.token, body: { code: 'AAAA-BBBB-CCCC' } })).status).toBe(404);
    expect((await call(s, 'POST', '/billing/redeem', { body: { code: 'AAAA-BBBB-CCCC' } })).status).toBe(401);
  });

  it('adds time on top of remaining Premium', async () => {
    const [a, b] = await makeCodes(30, 2);
    const r = await register(s);
    await call(s, 'POST', '/billing/redeem', { token: r.token, body: { code: a } });
    const { user } = await json(await call(s, 'POST', '/billing/redeem', { token: r.token, body: { code: b } }));
    expect(user.premiumUntil).toBe(s.clock.now() + 60 * DAY);
  });

  it('brings sync back after the trial ended', async () => {
    const start = s.clock.now();
    const [code] = await makeCodes(365, 1);
    const r = await register(s);
    s.clock.advance(20 * DAY);
    try {
      expect((await call(s, 'POST', '/sync/push', { token: r.token, body: { items: [item('z', 1)] } })).status).toBe(402);
      const { user } = await json(await call(s, 'POST', '/billing/redeem', { token: r.token, body: { code } }));
      expect(user.premiumUntil).toBe(s.clock.now() + 365 * DAY);
      expect((await call(s, 'POST', '/sync/push', { token: r.token, body: { items: [item('z', 1)] } })).status).toBe(200);
      expect((await json(await call(s, 'GET', '/auth/me', { token: r.token }))).user.storageLimit).toBe(10 * 1024 ** 3);
    } finally {
      s.clock.set(start);
    }
  });
});
