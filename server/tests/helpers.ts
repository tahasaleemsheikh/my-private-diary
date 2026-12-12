import type { KeyBundle, RegisterReq, SessionRes } from '../../shared/api.ts';
import { createTestServer, type TestServer } from '../src/testing.ts';

export const API = '/api/v1';

export const b64 = (bytes: number, fill: number) => Buffer.alloc(bytes, fill).toString('base64');
export const authKey = (seed: number) => b64(32, seed);
export const bundle = (seed: number, iterations = 600_000): KeyBundle => ({
  salt: b64(16, seed),
  iterations,
  iv: b64(12, seed),
  ct: b64(48, seed),
});

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}${++counter}-${Math.random().toString(36).slice(2, 8)}@example.com`;

export interface CallOptions {
  token?: string;
  body?: unknown;
  raw?: BodyInit;
  headers?: Record<string, string>;
}

export async function call(s: TestServer, method: string, path: string, opts: CallOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined = opts.raw;
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  return s.fetch(`http://localhost${API}${path}`, { method, headers, body });
}

export async function json<T = any>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

export function registerBody(email: string, seed = 1, deviceName = 'Test phone'): RegisterReq {
  return {
    email,
    authKey: authKey(seed),
    keyBundle: bundle(seed),
    recovery: { ...bundle(seed + 100, 10_000), authKey: authKey(seed + 100) },
    deviceName,
  };
}

export async function register(s: TestServer, email = uniqueEmail(), seed = 1): Promise<SessionRes & { email: string }> {
  const res = await call(s, 'POST', '/auth/register', { body: registerBody(email, seed) });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${await res.text()}`);
  return { ...(await json<SessionRes>(res)), email };
}

export async function login(s: TestServer, email: string, seed = 1, deviceName = 'Laptop'): Promise<Response> {
  return call(s, 'POST', '/auth/login', { body: { email, authKey: authKey(seed), deviceName } });
}

/** A fake encrypted record: iv 12 bytes, ct >= 16 bytes. */
export const item = (id: string, updatedAt: number, fill = 7, ctBytes = 40) => ({
  id,
  updatedAt,
  iv: b64(12, fill),
  ct: b64(ctBytes, fill),
});

export { createTestServer, type TestServer };
