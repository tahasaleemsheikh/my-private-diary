import { describe, expect, it } from 'vitest';
import { WrongKeyError } from '../../src/lib/crypto';
import { ApiError, SyncApi, errorMessage } from '../../src/lib/sync/api';
import {
  SignInCancelled,
  changePasswordEverywhere,
  deleteAccount,
  guessDeviceName,
  isValidEmail,
  loadSession,
  recoverEverywhere,
  resetRecoveryEverywhere,
  signInExisting,
  signInNewDevice,
  signOut,
  signUp,
} from '../../src/lib/sync/account';
import { SyncEngine } from '../../src/lib/sync/engine';
import type { Note } from '../../src/lib/types';
import { Vault, openDiaryDB } from '../../src/lib/vault';
import { FAKE_BASE, FakeServer } from './sync-fake-server';

const OPTS = { iterations: 1000, recoveryIterations: 1000 };
const newDb = () => openDiaryDB('acct-' + Math.random().toString(36).slice(2));
const PW = 'pass-word-123';
const EMAIL = 'me@example.com';

const note = (id: string, body: string, updatedAt = 1000): Note => ({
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

async function bodies(v: Vault): Promise<Record<string, string>> {
  const { records } = await v.loadAll();
  return Object.fromEntries(records.map((r) => [r.id, r.kind === 'note' ? r.body : r.kind]));
}

async function setup() {
  const server = new FakeServer();
  const cfg = { api: server.api(), ...OPTS, deviceName: 'Test' };
  const db = await newDb();
  const { vault, recoveryKey: localKey } = await Vault.create(db, PW, OPTS);
  await vault.putMany([note('a1', 'from A')]);
  const { recoveryKey, user } = await signUp(vault, ' Me@Example.COM ', PW, cfg);
  await new SyncEngine(vault, server.api()).sync();
  return { server, cfg, db, vault, recoveryKey, localKey, user };
}

describe('creating an account', () => {
  it('registers with a normalised email and stores an encrypted session', async () => {
    const { server, vault, user } = await setup();
    expect(server.users.has(EMAIL)).toBe(true);
    expect(user.email).toBe(EMAIL);
    const s = await loadSession(vault);
    expect(s).toMatchObject({ email: EMAIL, userId: user.id });
    // The session token is not stored readable.
    const raw = JSON.stringify(await vault.db.getAll('meta'));
    expect(raw).not.toContain(s!.token);
  });

  it('never sends the password or the data key in the clear', async () => {
    const { server } = await setup();
    const u = server.user(EMAIL);
    expect(JSON.stringify(u)).not.toContain(PW);
    expect(u.authKey).not.toBe(u.recoveryAuth);
  });

  it('refuses a wrong diary password and an email that is taken', async () => {
    const server = new FakeServer();
    const cfg = { api: server.api(), ...OPTS };
    const { vault } = await Vault.create(await newDb(), PW, OPTS);
    await expect(signUp(vault, EMAIL, 'nope', cfg)).rejects.toBeInstanceOf(WrongKeyError);
    await signUp(vault, EMAIL, PW, cfg);
    const { vault: other } = await Vault.create(await newDb(), PW, OPTS);
    await expect(signUp(other, EMAIL, PW, cfg)).rejects.toMatchObject({ code: 'email_taken' });
  });

  it('the new recovery key works and the old local one stops working', async () => {
    const { db, recoveryKey, localKey } = await setup();
    await expect(Vault.recover(db, localKey, 'x-new-pass-1', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
    const v = await Vault.recover(db, recoveryKey.toLowerCase(), 'x-new-pass-1', OPTS);
    expect((await bodies(v)).a1).toBe('from A');
  });
});

describe('signing in', () => {
  it('rejects a wrong password', async () => {
    const { cfg } = await setup();
    await expect(signInNewDevice(await newDb(), EMAIL, 'wrong', cfg)).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('combines a different diary into the account when confirmed', async () => {
    const { server, cfg, vault: a } = await setup();
    const dbC = await newDb();
    const { vault: c } = await Vault.create(dbC, 'c-own-password', OPTS);
    await c.putMany([note('c1', 'from C')]);
    let asked = 0;
    const res = await signInExisting(c, EMAIL, PW, async () => {
      asked++;
      return true;
    }, cfg);
    expect(asked).toBe(1);
    expect(res.combined).toBe(true);
    // Local records survived re-encryption with the account key.
    expect((await bodies(c)).c1).toBe('from C');
    // This device now unlocks with the account password only.
    await expect(Vault.unlock(dbC, 'c-own-password', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
    await Vault.unlock(dbC, PW, OPTS);

    await new SyncEngine(c, server.api()).sync();
    await new SyncEngine(a, server.api()).sync();
    expect(await bodies(a)).toMatchObject({ a1: 'from A', c1: 'from C' });
    expect(await bodies(c)).toMatchObject({ a1: 'from A', c1: 'from C' });
  });

  it('does nothing when combining is declined', async () => {
    const { server, cfg } = await setup();
    const dbC = await newDb();
    const { vault: c } = await Vault.create(dbC, 'c-own-password', OPTS);
    await c.putMany([note('c1', 'from C')]);
    await expect(signInExisting(c, EMAIL, PW, async () => false, cfg)).rejects.toBeInstanceOf(SignInCancelled);
    expect(await loadSession(c)).toBeNull();
    await Vault.unlock(dbC, 'c-own-password', OPTS);
    // The session created for the attempt was ended.
    expect([...server.sessions.values()]).toHaveLength(1);
  });

  it('signing back in on the same diary keeps its key', async () => {
    const { cfg, db, vault } = await setup();
    await signOut(vault, cfg);
    expect(await loadSession(vault)).toBeNull();
    const res = await signInExisting(vault, EMAIL, PW, async () => {
      throw new Error('should not ask');
    }, cfg);
    expect(res.combined).toBe(false);
    await Vault.unlock(db, PW, OPTS);
  });
});

describe('passwords and recovery everywhere', () => {
  it('changing the password changes it on the account too', async () => {
    const { cfg, db, vault } = await setup();
    await expect(changePasswordEverywhere(vault, 'wrong', 'new-pass-456', cfg)).rejects.toBeInstanceOf(WrongKeyError);
    await changePasswordEverywhere(vault, PW, 'new-pass-456', cfg);
    await Vault.unlock(db, 'new-pass-456', OPTS);
    await expect(Vault.unlock(db, PW, OPTS)).rejects.toBeInstanceOf(WrongKeyError);
    const b = await signInNewDevice(await newDb(), EMAIL, 'new-pass-456', cfg);
    expect((await bodies(b)).a1).toBe('from A');
    await expect(signInNewDevice(await newDb(), EMAIL, PW, cfg)).rejects.toMatchObject({ code: 'invalid_credentials' });
  });

  it('changing the password while signed out only changes it here', async () => {
    const { vault, db } = await Vault.create(await newDb(), PW, OPTS).then(async (r) => ({ ...r, db: r.vault.db }));
    await changePasswordEverywhere(vault, PW, 'local-only-1', { ...OPTS, api: new SyncApi({ base: FAKE_BASE, fetch: new FakeServer().fetch }) });
    await Vault.unlock(db, 'local-only-1', OPTS);
  });

  it('a new recovery key replaces the old one on the account', async () => {
    const { cfg, db, vault, recoveryKey } = await setup();
    const fresh = await resetRecoveryEverywhere(vault, PW, cfg);
    expect(fresh).not.toBe(recoveryKey);
    await expect(Vault.recover(db, recoveryKey, 'zz-new-pass', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
    const res = await recoverEverywhere(db, fresh, 'zz-new-pass', cfg);
    expect(res.accountUpdated).toBe(true);
  });

  it('"forgot password" with the recovery key resets the account password too', async () => {
    const { cfg, db, recoveryKey } = await setup();
    const res = await recoverEverywhere(db, recoveryKey, 'recovered-789', cfg);
    expect(res.accountUpdated).toBe(true);
    expect((await bodies(res.vault)).a1).toBe('from A');
    await Vault.unlock(db, 'recovered-789', OPTS);
    const b = await signInNewDevice(await newDb(), EMAIL, 'recovered-789', cfg);
    expect((await bodies(b)).a1).toBe('from A');
    // The new session works for syncing.
    await new SyncEngine(res.vault, cfg.api).sync();
  });

  it('recovering while offline still opens the diary', async () => {
    const { server, cfg, db, recoveryKey } = await setup();
    server.offline = true;
    const res = await recoverEverywhere(db, recoveryKey, 'offline-pass-1', cfg);
    expect(res.accountUpdated).toBe(false);
    expect(res.accountError).toBeInstanceOf(ApiError);
    await Vault.unlock(db, 'offline-pass-1', OPTS);
  });
});

describe('leaving', () => {
  it('signing out keeps the diary', async () => {
    const { cfg, vault, server } = await setup();
    await signOut(vault, cfg);
    expect(await loadSession(vault)).toBeNull();
    expect(server.sessions.size).toBe(0);
    expect((await bodies(vault)).a1).toBe('from A');
  });

  it('deleting the account needs the password and keeps the local diary', async () => {
    const { cfg, vault, server } = await setup();
    await expect(deleteAccount(vault, 'wrong', cfg)).rejects.toBeInstanceOf(WrongKeyError);
    await deleteAccount(vault, PW, cfg);
    expect(server.users.size).toBe(0);
    expect(await loadSession(vault)).toBeNull();
    expect((await bodies(vault)).a1).toBe('from A');
  });
});

describe('helpers', () => {
  it('validates emails', () => {
    expect(isValidEmail('a@b.co')).toBe(true);
    expect(isValidEmail(' me@example.com ')).toBe(true);
    expect(isValidEmail('nope')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  it('names devices', () => {
    expect(guessDeviceName('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(
      'Chrome on Android',
    );
    expect(guessDeviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe(
      'Edge on Windows',
    );
  });

  it('turns errors into friendly messages', () => {
    expect(errorMessage(new ApiError('', 'offline', 0))).toMatch(/internet/);
    expect(errorMessage(new WrongKeyError())).toBe('Wrong password.');
  });
});
