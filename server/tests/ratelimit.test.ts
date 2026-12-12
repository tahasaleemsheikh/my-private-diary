import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/ratelimit.ts';
import { call, createTestServer, json, login, register, uniqueEmail, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer({
    config: { rateLimits: { authPerIp: 1000, authPerEmail: 3, registerPerIp: 1000, perSession: 5 } },
  });
});
afterAll(async () => {
  await s.close();
});

describe('rate limits', () => {
  it('limits login attempts per email', async () => {
    const r = await register(s);
    for (let i = 0; i < 3; i++) expect((await login(s, r.email, 77)).status).toBe(401);
    const blocked = await login(s, r.email, 1);
    expect(blocked.status).toBe(429);
    expect((await json(blocked)).code).toBe('rate_limited');
    // Other emails are not affected.
    expect((await login(s, uniqueEmail('other'))).status).toBe(401);
    // After a minute it works again.
    s.clock.advance(61_000);
    expect((await login(s, r.email, 1)).status).toBe(200);
  });

  it('limits requests per session', async () => {
    const r = await register(s);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await call(s, 'GET', '/auth/me', { token: r.token })).status);
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });

  it('fixed windows reset', () => {
    let t = 0;
    const rl = new RateLimiter(() => t);
    expect(rl.hit('k', 2, 1000)).toBe(true);
    expect(rl.hit('k', 2, 1000)).toBe(true);
    expect(rl.hit('k', 2, 1000)).toBe(false);
    t = 1001;
    expect(rl.hit('k', 2, 1000)).toBe(true);
  });
});
