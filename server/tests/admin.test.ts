import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { pgliteDb } from '../src/db.ts';
import { migrate } from '../src/schema.ts';
import { testConfig } from '../src/testing.ts';
import { call, createTestServer, item, json, register, registerBody, uniqueEmail, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

const admin = { authorization: 'Bearer test-admin' };

describe('admin', () => {
  it('needs the admin token', async () => {
    expect((await call(s, 'GET', '/admin/stats')).status).toBe(401);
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

  it('reports users, items and stored bytes', async () => {
    const r = await register(s);
    await call(s, 'POST', '/sync/push', { token: r.token, body: { items: [item('i', 1)] } });
    const stats = await json(await call(s, 'GET', '/admin/stats', { headers: admin }));
    expect(Object.keys(stats).sort()).toEqual(['blobsBytes', 'items', 'users']);
    expect(stats.users).toBeGreaterThanOrEqual(1);
    expect(stats.items).toBeGreaterThanOrEqual(1);
    expect(typeof stats.blobsBytes).toBe('number');
  });

  it('no longer offers billing or code endpoints', async () => {
    expect((await call(s, 'GET', '/billing/plans')).status).toBe(404);
    expect((await call(s, 'POST', '/admin/codes', { headers: admin, body: { days: 30, count: 1 } })).status).toBe(404);
  });
});

describe('older databases', () => {
  it('still migrate and work when they have the old paid-plan columns and code table', async () => {
    const db = await pgliteDb(':memory:');
    try {
      // The users table and redeem_codes table as they were created when sync was paid.
      await db.exec(`CREATE TABLE users (
        id text PRIMARY KEY, email text NOT NULL UNIQUE, auth_salt bytea NOT NULL, auth_hash bytea NOT NULL,
        kdf_salt text NOT NULL, kdf_iterations integer NOT NULL, key_iv text NOT NULL, key_ct text NOT NULL,
        rec_salt text NOT NULL, rec_iterations integer NOT NULL, rec_iv text NOT NULL, rec_ct text NOT NULL,
        rec_auth_salt bytea NOT NULL, rec_auth_hash bytea NOT NULL, created_at bigint NOT NULL,
        trial_ends_at bigint, premium_until bigint, storage_used bigint NOT NULL DEFAULT 0)`);
      await db.exec(`CREATE TABLE redeem_codes (
        code text PRIMARY KEY, days integer NOT NULL, created_at bigint NOT NULL,
        used_by text REFERENCES users(id) ON DELETE SET NULL, used_at bigint)`);
      await migrate(db);
      await migrate(db); // safe to run again

      const app = createApp({ db, config: testConfig() });
      const res = await app.request('http://localhost/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(registerBody(uniqueEmail())),
      });
      expect(res.status).toBe(201);
      const { token } = await res.json();
      const pushed = await app.request('http://localhost/api/v1/sync/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ items: [item('old-db', 1)] }),
      });
      expect(pushed.status).toBe(200);
    } finally {
      await db.close();
    }
  });
});
