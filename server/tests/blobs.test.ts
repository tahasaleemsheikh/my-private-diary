import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '../../shared/api.ts';
import { call, createTestServer, json, register, type TestServer } from './helpers.ts';

let s: TestServer;
beforeAll(async () => {
  s = await createTestServer();
});
afterAll(async () => {
  await s.close();
});

const bytes = (n: number, fill = 5): Uint8Array<ArrayBuffer> => new Uint8Array(n).fill(fill);
const put = (token: string, id: string, data: Uint8Array<ArrayBuffer>, mime = 'image/jpeg') =>
  call(s, 'PUT', `/blobs/${id}`, { token, raw: data, headers: { 'x-blob-mime': mime, 'content-type': 'application/octet-stream' } });
const used = async (token: string) => (await json(await call(s, 'GET', '/auth/me', { token }))).user.storageUsed as number;

describe('encrypted files', () => {
  it('stores and returns the exact bytes with their type', async () => {
    const r = await register(s);
    const data = new Uint8Array(200).map((_, i) => i);
    expect((await put(r.token, 'ph_abc', data)).status).toBe(204);
    const res = await call(s, 'GET', '/blobs/ph_abc', { token: r.token });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-blob-mime')).toBe('image/jpeg');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(data);
    expect(await used(r.token)).toBe(200);
  });

  it('lists, replaces and deletes files, keeping the storage count right', async () => {
    const r = await register(s);
    await put(r.token, 'a', bytes(100));
    await put(r.token, 'th_a', bytes(40));
    expect((await json(await call(s, 'GET', '/blobs', { token: r.token }))).ids).toEqual(['a', 'th_a']);
    await put(r.token, 'a', bytes(150), 'audio/webm');
    expect(await used(r.token)).toBe(190);
    const res = await call(s, 'GET', '/blobs/a', { token: r.token });
    expect(res.headers.get('x-blob-mime')).toBe('audio/webm');

    expect((await call(s, 'DELETE', '/blobs/a', { token: r.token })).status).toBe(204);
    expect((await call(s, 'DELETE', '/blobs/a', { token: r.token })).status).toBe(204);
    expect(await used(r.token)).toBe(40);
    expect((await call(s, 'GET', '/blobs/a', { token: r.token })).status).toBe(404);
  });

  it('keeps files private to their owner', async () => {
    const a = await register(s);
    const b = await register(s);
    await put(a.token, 'secret', bytes(64));
    expect((await call(s, 'GET', '/blobs/secret', { token: b.token })).status).toBe(404);
    expect((await call(s, 'GET', '/blobs/secret')).status).toBe(401);
  });

  it('validates ids, types and sizes', async () => {
    const r = await register(s);
    expect((await put(r.token, 'bad%20id', bytes(64))).status).toBe(400);
    expect((await put(r.token, 'ok', bytes(64), 'not a mime')).status).toBe(400);
    expect((await put(r.token, 'tiny', bytes(10))).status).toBe(400);
    const big = await put(r.token, 'big', bytes(LIMITS.blobBytes + 2048));
    expect(big.status).toBe(413);
    expect((await json(big)).code).toBe('too_large');
  });

  it('refuses uploads over the storage limit', async () => {
    const r = await register(s);
    await s.db.query('UPDATE users SET storage_used = $1 WHERE id = $2', [LIMITS.userStorage - 50, r.user.id]);
    const res = await put(r.token, 'over', bytes(100));
    expect(res.status).toBe(413);
    expect((await put(r.token, 'fits', bytes(40))).status).toBe(204);
  });

  it('uploads keep working for an account that is more than a year old', async () => {
    const start = s.clock.now();
    const r = await register(s);
    await put(r.token, 'keep', bytes(64));
    s.clock.advance(400 * 86_400_000);
    try {
      expect((await put(r.token, 'new', bytes(64))).status).toBe(204);
      expect((await call(s, 'GET', '/blobs/keep', { token: r.token })).status).toBe(200);
      expect((await call(s, 'GET', '/blobs/new', { token: r.token })).status).toBe(200);
    } finally {
      s.clock.set(start);
    }
  });
});
