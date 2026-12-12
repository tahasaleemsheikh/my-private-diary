import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '../../shared/api.ts';
import {
  authKey,
  bundle,
  call,
  createTestServer,
  item,
  json,
  login,
  register,
  registerBody,
  uniqueEmail,
  type TestServer,
} from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

describe('basics', () => {
  it('health check', async () => {
    const res = await call(s, 'GET', '/health');
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ ok: true });
  });

  it('unknown routes return JSON 404', async () => {
    const res = await call(s, 'GET', '/does-not-exist');
    expect(res.status).toBe(404);
    expect(await json(res)).toEqual({ error: 'Not found', code: 'not_found' });
    const outside = await s.fetch('http://localhost/elsewhere');
    expect(outside.status).toBe(404);
  });

  it('sends security headers and never caches API responses', async () => {
    const res = await call(s, 'GET', '/health');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('CORS allows only configured origins', async () => {
    const ok = await call(s, 'OPTIONS', '/auth/me', {
      headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    expect(ok.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
    const bad = await call(s, 'OPTIONS', '/auth/me', {
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' },
    });
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
    const get = await call(s, 'GET', '/health', { headers: { Origin: 'http://localhost:4173' } });
    expect(get.headers.get('access-control-expose-headers')?.toLowerCase()).toContain('x-blob-mime');
  });

  it('rejects invalid JSON and invalid fields with 400', async () => {
    const bad = await s.fetch('http://localhost/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(bad.status).toBe(400);
    expect((await json(bad)).code).toBe('bad_request');
    const badEmail = await call(s, 'POST', '/auth/register', { body: registerBody('not-an-email') });
    expect(badEmail.status).toBe(400);
    const shortKey = await call(s, 'POST', '/auth/register', {
      body: { ...registerBody(uniqueEmail()), authKey: Buffer.alloc(16).toString('base64') },
    });
    expect(shortKey.status).toBe(400);
  });
});

describe('register and login', () => {
  it('registers a free account and returns the stored key bundles', async () => {
    const email = uniqueEmail();
    const r = await register(s, email, 3);
    expect(r.token.length).toBeGreaterThan(30);
    expect(r.user).toEqual({
      id: expect.any(String),
      email,
      createdAt: s.clock.now(),
      storageUsed: 0,
      storageLimit: LIMITS.userStorage,
    });
    expect(r.keyBundle).toEqual(bundle(3));
    expect(r.recovery).toEqual(bundle(103, 10_000));
  });

  it('normalises email case and refuses duplicates', async () => {
    const email = uniqueEmail('Dup');
    await register(s, email);
    const again = await call(s, 'POST', '/auth/register', { body: registerBody('  ' + email.toUpperCase() + ' ') });
    expect(again.status).toBe(409);
    expect((await json(again)).code).toBe('email_taken');
    const res = await login(s, email.toUpperCase());
    expect(res.status).toBe(200);
  });

  it('logs in with the right auth key only', async () => {
    const { email } = await register(s, uniqueEmail(), 5);
    const ok = await login(s, email, 5);
    expect(ok.status).toBe(200);
    const body = await json(ok);
    expect(body.keyBundle).toEqual(bundle(5));
    const wrong = await login(s, email, 6);
    expect(wrong.status).toBe(401);
    expect((await json(wrong)).code).toBe('invalid_credentials');
    const unknown = await login(s, uniqueEmail('ghost'));
    expect(unknown.status).toBe(401);
    expect((await json(unknown)).code).toBe('invalid_credentials');
  });

  it('prelogin returns real params, and stable look-alike params for unknown emails', async () => {
    const { email } = await register(s, uniqueEmail(), 8);
    const real = await json(await call(s, 'POST', '/auth/prelogin', { body: { email } }));
    expect(real).toEqual({ salt: bundle(8).salt, iterations: 600_000 });

    const ghost = uniqueEmail('ghost');
    const a = await json(await call(s, 'POST', '/auth/prelogin', { body: { email: ghost } }));
    const b = await json(await call(s, 'POST', '/auth/prelogin', { body: { email: ghost.toUpperCase() } }));
    expect(a).toEqual(b);
    expect(a.iterations).toBe(600_000);
    expect(Buffer.from(a.salt, 'base64').length).toBe(16);
    expect(a.salt.length).toBe(real.salt.length);
    const other = await json(await call(s, 'POST', '/auth/prelogin', { body: { email: uniqueEmail('ghost') } }));
    expect(other.salt).not.toBe(a.salt);
  });

  it('me needs a valid token', async () => {
    const r = await register(s);
    const me = await call(s, 'GET', '/auth/me', { token: r.token });
    expect(me.status).toBe(200);
    expect((await json(me)).user.email).toBe(r.email);
    expect((await call(s, 'GET', '/auth/me')).status).toBe(401);
    expect((await call(s, 'GET', '/auth/me', { token: 'x'.repeat(43) })).status).toBe(401);
  });

  it('logout ends only the current session', async () => {
    const r = await register(s);
    const other = await json(await login(s, r.email));
    expect((await call(s, 'POST', '/auth/logout', { token: r.token })).status).toBe(204);
    expect((await call(s, 'GET', '/auth/me', { token: r.token })).status).toBe(401);
    expect((await call(s, 'GET', '/auth/me', { token: other.token })).status).toBe(200);
  });
});

describe('sessions (devices)', () => {
  it('lists devices and can sign one out', async () => {
    const r = await register(s);
    const laptop = await json(await login(s, r.email, 1, 'Laptop'));
    const list = await json(await call(s, 'GET', '/sessions', { token: r.token }));
    expect(list.sessions).toHaveLength(2);
    const me = list.sessions.find((x: { current: boolean }) => x.current);
    expect(me.deviceName).toBe('Test phone');
    const lap = list.sessions.find((x: { deviceName: string }) => x.deviceName === 'Laptop');
    expect(lap.current).toBe(false);

    expect((await call(s, 'DELETE', `/sessions/${lap.id}`, { token: r.token })).status).toBe(204);
    expect((await call(s, 'GET', '/auth/me', { token: laptop.token })).status).toBe(401);
    expect((await call(s, 'DELETE', `/sessions/${lap.id}`, { token: r.token })).status).toBe(404);
  });

  it('cannot revoke another user’s session', async () => {
    const a = await register(s);
    const b = await register(s);
    const bSessions = await json(await call(s, 'GET', '/sessions', { token: b.token }));
    const res = await call(s, 'DELETE', `/sessions/${bSessions.sessions[0].id}`, { token: a.token });
    expect(res.status).toBe(404);
    expect((await call(s, 'GET', '/auth/me', { token: b.token })).status).toBe(200);
  });
});

describe('password and recovery', () => {
  it('changes the password; the old one stops working', async () => {
    const r = await register(s, uniqueEmail(), 10);
    const other = await json(await login(s, r.email, 10));
    const wrong = await call(s, 'POST', '/auth/password', {
      token: r.token,
      body: { authKey: authKey(99), newAuthKey: authKey(11), keyBundle: bundle(11) },
    });
    expect(wrong.status).toBe(401);
    const ok = await call(s, 'POST', '/auth/password', {
      token: r.token,
      body: { authKey: authKey(10), newAuthKey: authKey(11), keyBundle: bundle(11) },
    });
    expect(ok.status).toBe(204);
    expect((await login(s, r.email, 10)).status).toBe(401);
    const res = await json(await login(s, r.email, 11));
    expect(res.keyBundle).toEqual(bundle(11));
    // Other devices stay signed in unless asked.
    expect((await call(s, 'GET', '/auth/me', { token: other.token })).status).toBe(200);
  });

  it('can sign out other devices when changing the password', async () => {
    const r = await register(s, uniqueEmail(), 12);
    const other = await json(await login(s, r.email, 12));
    const ok = await call(s, 'POST', '/auth/password', {
      token: r.token,
      body: { authKey: authKey(12), newAuthKey: authKey(13), keyBundle: bundle(13), signOutOthers: true },
    });
    expect(ok.status).toBe(204);
    expect((await call(s, 'GET', '/auth/me', { token: other.token })).status).toBe(401);
    expect((await call(s, 'GET', '/auth/me', { token: r.token })).status).toBe(200);
  });

  it('recovers an account with the recovery key and ends all old sessions', async () => {
    const r = await register(s, uniqueEmail(), 20);
    const start = await json(await call(s, 'POST', '/auth/recover/start', { body: { email: r.email } }));
    expect(start.recovery).toEqual(bundle(120, 10_000));

    const bad = await call(s, 'POST', '/auth/recover/finish', {
      body: { email: r.email, recoveryAuthKey: authKey(99), newAuthKey: authKey(21), keyBundle: bundle(21), deviceName: 'New phone' },
    });
    expect(bad.status).toBe(401);

    const fin = await call(s, 'POST', '/auth/recover/finish', {
      body: { email: r.email, recoveryAuthKey: authKey(120), newAuthKey: authKey(21), keyBundle: bundle(21), deviceName: 'New phone' },
    });
    expect(fin.status).toBe(200);
    const session = await json(fin);
    expect(session.keyBundle).toEqual(bundle(21));
    expect((await call(s, 'GET', '/auth/me', { token: r.token })).status).toBe(401);
    expect((await call(s, 'GET', '/auth/me', { token: session.token })).status).toBe(200);
    expect((await login(s, r.email, 20)).status).toBe(401);
    expect((await login(s, r.email, 21)).status).toBe(200);
  });

  it('recover/start gives stable fake bundles for unknown emails', async () => {
    const ghost = uniqueEmail('ghost');
    const a = await json(await call(s, 'POST', '/auth/recover/start', { body: { email: ghost } }));
    const b = await json(await call(s, 'POST', '/auth/recover/start', { body: { email: ghost } }));
    expect(a).toEqual(b);
    expect(a.recovery.iterations).toBe(10_000);
    expect(Buffer.from(a.recovery.iv, 'base64').length).toBe(12);
    expect(Buffer.from(a.recovery.ct, 'base64').length).toBe(48);
    const fin = await call(s, 'POST', '/auth/recover/finish', {
      body: { email: ghost, recoveryAuthKey: authKey(1), newAuthKey: authKey(2), keyBundle: bundle(2), deviceName: 'x' },
    });
    expect(fin.status).toBe(401);
  });

  it('replaces the recovery key', async () => {
    const r = await register(s, uniqueEmail(), 30);
    const res = await call(s, 'POST', '/auth/recovery', {
      token: r.token,
      body: { authKey: authKey(30), recovery: { ...bundle(31, 10_000), authKey: authKey(31) } },
    });
    expect(res.status).toBe(204);
    const start = await json(await call(s, 'POST', '/auth/recover/start', { body: { email: r.email } }));
    expect(start.recovery).toEqual(bundle(31, 10_000));
    const oldKey = await call(s, 'POST', '/auth/recover/finish', {
      body: { email: r.email, recoveryAuthKey: authKey(130), newAuthKey: authKey(32), keyBundle: bundle(32), deviceName: 'x' },
    });
    expect(oldKey.status).toBe(401);
    const newKey = await call(s, 'POST', '/auth/recover/finish', {
      body: { email: r.email, recoveryAuthKey: authKey(31), newAuthKey: authKey(32), keyBundle: bundle(32), deviceName: 'x' },
    });
    expect(newKey.status).toBe(200);
  });
});

describe('account deletion', () => {
  it('needs the auth key, then removes the user and everything stored', async () => {
    const r = await register(s, uniqueEmail(), 40);
    await call(s, 'POST', '/sync/push', { token: r.token, body: { items: [item('a', 1), item('b', 2)] } });
    await call(s, 'PUT', '/blobs/photo1', { token: r.token, raw: new Uint8Array(64).fill(3), headers: { 'x-blob-mime': 'image/jpeg' } });

    expect((await call(s, 'POST', '/account/delete', { token: r.token, body: { authKey: authKey(41) } })).status).toBe(401);
    expect((await call(s, 'POST', '/account/delete', { token: r.token, body: { authKey: authKey(40) } })).status).toBe(204);

    expect((await call(s, 'GET', '/auth/me', { token: r.token })).status).toBe(401);
    expect((await login(s, r.email, 40)).status).toBe(401);
    const items = await s.db.query('SELECT 1 FROM items WHERE user_id = $1', [r.user.id]);
    const blobs = await s.db.query('SELECT 1 FROM blobs WHERE user_id = $1', [r.user.id]);
    const sessions = await s.db.query('SELECT 1 FROM sessions WHERE user_id = $1', [r.user.id]);
    expect(items.length + blobs.length + sessions.length).toBe(0);
    // The email can be used again.
    expect((await call(s, 'POST', '/auth/register', { body: registerBody(r.email, 42) })).status).toBe(201);
  });
});

describe('what the server stores', () => {
  it('keeps only hashes of tokens and auth keys', async () => {
    const r = await register(s, uniqueEmail(), 50);
    const [u] = await s.db.query<{ auth_hash: Uint8Array }>('SELECT auth_hash FROM users WHERE id = $1', [r.user.id]);
    expect(Buffer.from(u.auth_hash).equals(Buffer.from(authKey(50), 'base64'))).toBe(false);
    const sessions = await s.db.query<{ token_hash: Uint8Array }>('SELECT token_hash FROM sessions WHERE user_id = $1', [r.user.id]);
    for (const row of sessions) expect(Buffer.from(row.token_hash).toString('base64url')).not.toBe(r.token);
  });
});
