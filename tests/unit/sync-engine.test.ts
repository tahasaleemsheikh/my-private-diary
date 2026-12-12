import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../shared/api';
import { WrongKeyError } from '../../src/lib/crypto';
import { ApiError, SyncApi } from '../../src/lib/sync/api';
import { loadSession, signInNewDevice, signUp } from '../../src/lib/sync/account';
import { SyncEngine } from '../../src/lib/sync/engine';
import type { Entry, Note } from '../../src/lib/types';
import { Vault, openDiaryDB } from '../../src/lib/vault';
import { FAKE_BASE, FakeServer } from './sync-fake-server';

const OPTS = { iterations: 1000, recoveryIterations: 1000 };
const newDb = () => openDiaryDB('sync-' + Math.random().toString(36).slice(2));
const PW = 'pass-word-123';
const EMAIL = 'me@example.com';

function entry(id: string, title: string, updatedAt: number, photos: Entry['photos'] = []): Entry {
  return {
    id,
    kind: 'entry',
    createdAt: 1,
    updatedAt,
    journalId: 'journal-personal',
    date: '2026-12-12',
    time: '09:30',
    title,
    body: 'body of ' + title,
    mood: 4,
    tags: [],
    photos,
    favorite: false,
  };
}

const note = (id: string, body: string, updatedAt: number): Note => ({
  id,
  kind: 'note',
  createdAt: 1,
  updatedAt,
  title: 'n',
  body,
  pinned: false,
  color: 'default',
  checklist: null,
});

async function titles(v: Vault): Promise<Record<string, string>> {
  const { records } = await v.loadAll();
  const out: Record<string, string> = {};
  for (const r of records) out[r.id] = r.kind === 'entry' ? r.title : r.kind === 'note' ? r.body : r.kind;
  return out;
}

/** Device A signs up; device B signs in to the same account. */
async function twoDevices() {
  const server = new FakeServer();
  const cfg = { api: server.api(), ...OPTS, deviceName: 'Test' };
  const dbA = await newDb();
  const { vault: a } = await Vault.create(dbA, PW, OPTS);
  await a.putMany([entry('e1', 'First day', 1000)]);
  await signUp(a, EMAIL, PW, cfg);
  const engA = new SyncEngine(a, server.api());
  await engA.sync();
  const dbB = await newDb();
  const b = await signInNewDevice(dbB, EMAIL, PW, cfg);
  const engB = new SyncEngine(b, server.api());
  return { server, cfg, a, b, dbA, dbB, engA, engB };
}

describe('sync between two devices', () => {
  it('a new device gets everything and opens with the account password', async () => {
    const { b, dbB } = await twoDevices();
    expect(await titles(b)).toEqual({ e1: 'First day' });
    const again = await Vault.unlock(dbB, PW, OPTS);
    expect(await titles(again)).toEqual({ e1: 'First day' });
    await expect(Vault.unlock(dbB, 'wrong-password', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
  });

  it('only ciphertext reaches the server', async () => {
    const { server } = await twoDevices();
    const stored = JSON.stringify([...server.user(EMAIL).items.values()]);
    expect(stored).not.toContain('First day');
    expect(stored).not.toContain(PW);
  });

  it('new and edited records flow both ways', async () => {
    const { a, b, engA, engB } = await twoDevices();
    await b.putMany([note('n1', 'from B', 2000)]);
    expect((await engB.sync()).pushed).toBe(1);
    const res = await engA.sync();
    expect(res.changed).toBe(1);
    expect(await titles(a)).toMatchObject({ e1: 'First day', n1: 'from B' });

    await a.putMany([entry('e1', 'First day, edited', 3000)]);
    await engA.sync();
    await engB.sync();
    expect((await titles(b)).e1).toBe('First day, edited');
  });

  it('when both edit, the newest change wins on both devices', async () => {
    const { a, b, engA, engB } = await twoDevices();
    await a.putMany([entry('e1', 'A version', 5000)]);
    await b.putMany([entry('e1', 'B version (newer)', 6000)]);
    await engA.sync();
    await engB.sync(); // B is newer: accepted
    await engA.sync(); // A gets B's version
    expect((await titles(a)).e1).toBe('B version (newer)');
    expect((await titles(b)).e1).toBe('B version (newer)');

    // Older local edit loses: the server copy comes back as a conflict.
    await a.putMany([entry('e1', 'stale', 4000)]);
    const res = await engA.sync();
    expect(res.pushed).toBe(0);
    expect((await titles(a)).e1).toBe('B version (newer)');
    expect(await a.getDirty()).toHaveLength(0);
  });

  it('permanent deletes (tombstones) reach the other device', async () => {
    const { a, b, engA, engB } = await twoDevices();
    await a.destroy(['e1']);
    await engA.sync();
    const res = await engB.sync();
    expect(res.changed).toBe(1);
    expect(await titles(b)).toEqual({});
  });

  it('photos are uploaded and downloaded, still encrypted', async () => {
    const { server, a, b, engA, engB } = await twoDevices();
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await a.putBlob('ph1', bytes, 'image/jpeg');
    await a.putBlob('th_ph1', new Uint8Array([9, 9]), 'image/jpeg');
    await a.putMany([entry('e2', 'With photo', 2000, [{ id: 'ph1', w: 10, h: 10 }])]);
    const up = await engA.sync();
    expect(up.blobsUp).toBe(2);
    expect(await a.listUnsyncedBlobs()).toEqual([]);
    expect([...server.user(EMAIL).blobs.keys()].sort()).toEqual(['ph1', 'th_ph1']);

    const down = await engB.sync();
    expect(down.blobsDown).toBe(2);
    const blob = await b.getBlob('ph1');
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);
    expect(blob!.type).toBe('image/jpeg');
  });

  it('a new device does not overwrite the account settings', async () => {
    const server = new FakeServer();
    const cfg = { api: server.api(), ...OPTS, deviceName: 'Test' };
    const { vault: a } = await Vault.create(await newDb(), PW, OPTS);
    await a.putMany([{ ...note('x', 'x', 1), id: 'settings', kind: 'note' } as Note]);
    await signUp(a, EMAIL, PW, cfg);
    await new SyncEngine(a, server.api()).sync();
    const b = await signInNewDevice(await newDb(), EMAIL, PW, cfg);
    // The account copy was downloaded before the device opened.
    expect((await titles(b)).settings).toBe('x');
  });

  it('pages through large pushes and pulls', async () => {
    const { server, a, b, engA, engB } = await twoDevices();
    const many = Array.from({ length: LIMITS.pushItems * 2 + 17 }, (_, i) => note('m' + i, 'n' + i, 10_000 + i));
    await a.putMany(many);
    server.log.length = 0;
    const res = await engA.sync();
    expect(res.pushed).toBe(many.length);
    expect(server.log.filter((l) => l === 'POST /sync/push')).toHaveLength(3);
    server.log.length = 0;
    const pulled = await engB.sync();
    expect(pulled.changed).toBe(many.length);
    expect(server.log.filter((l) => l === 'GET /sync/pull').length).toBeGreaterThan(2);
    expect(Object.keys(await titles(b))).toHaveLength(many.length + 1);
  });
});

describe('sync engine behaviour', () => {
  it('runs one sync at a time', async () => {
    const { engA } = await twoDevices();
    const p1 = engA.sync();
    const p2 = engA.sync();
    expect(p1).toBe(p2);
    await p1;
    expect(engA.busy).toBe(false);
  });

  it('remembers the cursor and last sync time', async () => {
    const { a, engA } = await twoDevices();
    const before = await loadSession(a);
    await a.putMany([note('c1', 'c', 2000)]);
    await engA.sync();
    const after = await loadSession(a);
    expect(after!.cursor).toBeGreaterThan(before!.cursor);
    expect(after!.lastSyncAt).not.toBeNull();
  });

  it('when cloud storage is full, records still sync and photos wait on this device', async () => {
    const { server, a, b, engA, engB } = await twoDevices();
    await b.putMany([note('n-before', 'arrives', 2000)]);
    await engB.sync();
    server.user(EMAIL).storageFull = true;
    await a.putMany([note('n-local', 'sent', 3000)]);
    await a.putBlob('ph9', new Uint8Array([1]), 'image/jpeg');
    const res = await engA.sync();
    expect(res.blobError).toBe('too_large');
    expect(res.pushed).toBe(1);
    expect((await titles(a))['n-before']).toBe('arrives');
    expect(await a.getDirty()).toEqual([]);
    expect(await a.listUnsyncedBlobs()).toEqual(['ph9']);

    server.user(EMAIL).storageFull = false;
    const again = await engA.sync();
    expect(again.blobError).toBeNull();
    expect(await a.listUnsyncedBlobs()).toEqual([]);
  });

  it('a signed-out device (revoked session) gets an unauthorized error', async () => {
    const { server, a, engA } = await twoDevices();
    const s = await loadSession(a);
    server.sessions.delete(s!.token);
    await expect(engA.sync()).rejects.toMatchObject({ code: 'unauthorized' });
  });

  it('network failures are reported as offline', async () => {
    const { server, engA } = await twoDevices();
    server.offline = true;
    const err = await engA.sync().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('offline');
  });

  it('refuses to run without a session', async () => {
    const { vault } = await Vault.create(await newDb(), PW, OPTS);
    const eng = new SyncEngine(vault, new SyncApi({ base: FAKE_BASE, fetch: new FakeServer().fetch }));
    await expect(eng.sync()).rejects.toMatchObject({ code: 'unauthorized' });
  });
});
