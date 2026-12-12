/**
 * Two devices syncing through the REAL server (in memory, no network).
 * Checks that they end up with the same diary and that the server only ever holds ciphertext.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestServer, type TestServer } from '../../server/src/testing.ts';
import { WrongKeyError } from '../../src/lib/crypto';
import { SyncApi } from '../../src/lib/sync/api';
import { changePasswordEverywhere, loadSession, signInNewDevice, signUp } from '../../src/lib/sync/account';
import { SyncEngine } from '../../src/lib/sync/engine';
import type { AnyRecord, Entry, Expense } from '../../src/lib/types';
import { Vault, openDiaryDB } from '../../src/lib/vault';

const OPTS = { iterations: 1000, recoveryIterations: 1000 };
const PW = 'correct horse battery';
const EMAIL = 'reader@example.com';
const SECRET = 'I hid the spare key under the blue flowerpot';
const DAY = 24 * 60 * 60 * 1000;

const newDb = () => openDiaryDB('int-' + Math.random().toString(36).slice(2));

const entry = (id: string, body: string, updatedAt: number, photos: string[] = []): Entry => ({
  id,
  kind: 'entry',
  createdAt: 1,
  updatedAt,
  journalId: 'j-default',
  date: '2026-12-01',
  time: '21:30',
  title: 'Tuesday',
  body,
  mood: 4,
  tags: ['home'],
  photos: photos.map((p) => ({ id: p, w: 10, h: 10 })),
  favorite: false,
});

const expense = (id: string, amount: number, updatedAt: number): Expense => ({
  id,
  kind: 'expense',
  createdAt: 1,
  updatedAt,
  type: 'expense',
  amount,
  categoryId: 'food',
  date: '2026-12-01',
  note: 'Biryani with Ali',
  method: 'cash',
});

async function byId(v: Vault): Promise<Record<string, AnyRecord>> {
  const { records, failed } = await v.loadAll();
  expect(failed).toBe(0);
  return Object.fromEntries(records.map((r) => [r.id, r]));
}

async function blobText(v: Vault, id: string): Promise<string | null> {
  const b = await v.getBlob(id);
  return b ? new TextDecoder().decode(await b.arrayBuffer()) : null;
}

/** Everything the server stores, as one string (bytea columns become hex). */
async function serverDump(server: TestServer): Promise<string> {
  const parts: string[] = [];
  for (const table of ['users', 'sessions', 'items', 'blobs']) {
    const rows = await server.db.query<Record<string, unknown>>(`SELECT * FROM ${table}`);
    parts.push(
      JSON.stringify(rows, (_k, v) =>
        v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : typeof v === 'bigint' ? String(v) : v,
      ),
    );
  }
  return parts.join('\n');
}

let server: TestServer;
let api: SyncApi;

beforeEach(async () => {
  server = await createTestServer();
  api = new SyncApi({ base: 'http://localhost/api/v1', fetch: server.fetch });
});

afterEach(async () => {
  await server.close();
});

/** Phone: an existing diary that signs up. Laptop: a fresh install that signs in. */
async function twoDevices() {
  const cfg = { api, ...OPTS, deviceName: 'Phone' };
  const { vault: phone } = await Vault.create(await newDb(), PW, OPTS);
  await phone.putMany([entry('e1', SECRET, 1000, ['p1']), expense('x1', 1250, 1000)]);
  await phone.putBlob('p1', new TextEncoder().encode('PHOTO-BYTES-full'), 'image/jpeg');
  await phone.putBlob('th_p1', new TextEncoder().encode('PHOTO-BYTES-thumb'), 'image/jpeg');
  const { recoveryKey } = await signUp(phone, EMAIL, PW, cfg);
  const first = await new SyncEngine(phone, api).sync();
  expect(first).toMatchObject({ pushed: 2, blobsUp: 2, needsPremium: false });

  const laptop = await signInNewDevice(await newDb(), EMAIL, PW, { ...cfg, deviceName: 'Laptop' });
  await new SyncEngine(laptop, api).sync();
  return { phone, laptop, recoveryKey, cfg };
}

describe('sync between two devices through the real server', () => {
  it('a new device gets every record and photo, decrypted', async () => {
    const { laptop } = await twoDevices();
    const recs = await byId(laptop);
    expect((recs.e1 as Entry).body).toBe(SECRET);
    expect((recs.x1 as Expense).amount).toBe(1250);
    expect(await blobText(laptop, 'p1')).toBe('PHOTO-BYTES-full');
    expect(await blobText(laptop, 'th_p1')).toBe('PHOTO-BYTES-thumb');
  });

  it('the server never sees the diary text, photos, password or recovery key', async () => {
    const { recoveryKey } = await twoDevices();
    const dump = await serverDump(server);
    expect(dump).toContain(EMAIL); // the login email is the only readable thing
    for (const secret of [SECRET, 'Biryani', 'PHOTO-BYTES', PW, recoveryKey, recoveryKey.replace(/-/g, '')]) {
      expect(dump).not.toContain(secret);
    }
  });

  it('edits and deletions on either side converge', async () => {
    const { phone, laptop } = await twoDevices();
    const phoneSync = new SyncEngine(phone, api);
    const laptopSync = new SyncEngine(laptop, api);

    await laptop.put(entry('e1', 'Edited on the laptop', 2000, ['p1']));
    await laptop.put(expense('x2', 300, 2000));
    await laptopSync.sync();
    await phone.destroy(['x1']);
    await phoneSync.sync();
    await laptopSync.sync();

    for (const v of [phone, laptop]) {
      const recs = await byId(v);
      expect((recs.e1 as Entry).body).toBe('Edited on the laptop');
      expect(recs.x1).toBeUndefined();
      expect((recs.x2 as Expense).amount).toBe(300);
    }
  });

  it('when both change the same entry, the newest edit wins everywhere', async () => {
    const { phone, laptop } = await twoDevices();
    await phone.put(entry('e1', 'phone version (older)', 3000, ['p1']));
    await laptop.put(entry('e1', 'laptop version (newer)', 4000, ['p1']));
    await new SyncEngine(laptop, api).sync();
    await new SyncEngine(phone, api).sync();
    await new SyncEngine(laptop, api).sync();
    for (const v of [phone, laptop]) expect(((await byId(v)).e1 as Entry).body).toBe('laptop version (newer)');
    expect(await phone.getDirty()).toEqual([]);
  });

  it('a photo deleted on one device is removed from the server', async () => {
    const { phone } = await twoDevices();
    const authed = api.withToken((await loadSession(phone))!.token);
    expect((await authed.listBlobs()).ids).toEqual(['p1', 'th_p1']);
    await phone.put(entry('e1', SECRET, 5000));
    await phone.deleteBlobs(['p1', 'th_p1']);
    await new SyncEngine(phone, api).sync();
    expect((await authed.listBlobs()).ids).toEqual([]);
    expect(await phone.pendingBlobDeletes()).toEqual([]);
  });

  it('after the trial, uploads stop but nothing is lost, and Premium turns them back on', async () => {
    const { phone, laptop } = await twoDevices();
    server.clock.advance(15 * DAY);
    await phone.put(entry('e2', 'written after the trial', 6000));
    const blocked = await new SyncEngine(phone, api).sync();
    expect(blocked.needsPremium).toBe(true);
    expect((await phone.getDirty()).map((r) => r.id)).toEqual(['e2']); // still queued

    const res = await server.fetch('http://localhost/api/v1/admin/codes', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + server.config.adminToken, 'content-type': 'application/json' },
      body: JSON.stringify({ days: 365, count: 1 }),
    });
    const { codes } = (await res.json()) as { codes: string[] };
    const me = await api.withToken((await loadSession(phone))!.token).redeem(codes[0]);
    expect(me.user.plan).toBe('premium');

    expect((await new SyncEngine(phone, api).sync()).needsPremium).toBe(false);
    await new SyncEngine(laptop, api).sync();
    expect(((await byId(laptop)).e2 as Entry).body).toBe('written after the trial');
  });

  it('a password change on one device applies to the account', async () => {
    const { phone, cfg } = await twoDevices();
    await changePasswordEverywhere(phone, PW, 'a brand new password', cfg);
    await expect(signInNewDevice(await newDb(), EMAIL, PW, cfg)).rejects.toThrow();
    const tablet = await signInNewDevice(await newDb(), EMAIL, 'a brand new password', cfg);
    expect(((await byId(tablet)).e1 as Entry).body).toBe(SECRET);
    // The phone's own lock uses the new password too.
    await expect(Vault.unlock(phone.db, PW)).rejects.toBeInstanceOf(WrongKeyError);
    await expect(Vault.unlock(phone.db, 'a brand new password')).resolves.toBeInstanceOf(Vault);
  });
});
