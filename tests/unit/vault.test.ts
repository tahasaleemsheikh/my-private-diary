import { describe, expect, it } from 'vitest';
import { WrongKeyError } from '../../src/lib/crypto';
import type { Entry, Note } from '../../src/lib/types';
import { BackupFormatError, Vault, openDiaryDB, parseBackup } from '../../src/lib/vault';

const OPTS = { iterations: 1000, recoveryIterations: 1000 };
const newDb = () => openDiaryDB('t-' + Math.random().toString(36).slice(2));

function entry(id: string, title: string, updatedAt = 1000, body = ''): Entry {
  return {
    id,
    kind: 'entry',
    createdAt: 1,
    updatedAt,
    journalId: 'journal-personal',
    date: '2026-12-12',
    time: '09:30',
    title,
    body,
    mood: 4,
    tags: ['test'],
    photos: [],
    favorite: false,
  };
}

function note(id: string, body: string, updatedAt = 1000): Note {
  return { id, kind: 'note', createdAt: 1, updatedAt, title: 'n', body, pinned: false, color: 'default', checklist: null };
}

const asText = (u: Uint8Array) => Buffer.from(u).toString('latin1');

async function createVault(password = 'correct horse') {
  const db = await newDb();
  const { vault, recoveryKey } = await Vault.create(db, password, OPTS);
  return { db, vault, recoveryKey, password };
}

describe('creating and unlocking', () => {
  it('reports whether a diary exists', async () => {
    const db = await newDb();
    expect(await Vault.hasVault(db)).toBe(false);
    await Vault.create(db, 'pw-123456', OPTS);
    expect(await Vault.hasVault(db)).toBe(true);
  });

  it('refuses to create a second diary on the same device', async () => {
    const { db } = await createVault();
    await expect(Vault.create(db, 'another', OPTS)).rejects.toThrow(/already exists/);
  });

  it('unlocks with the right password only', async () => {
    const { db, vault, password } = await createVault();
    await vault.put(entry('e1', 'Hello'));
    const again = await Vault.unlock(db, password);
    expect((await again.loadAll()).records).toHaveLength(1);
    await expect(Vault.unlock(db, 'wrong password')).rejects.toBeInstanceOf(WrongKeyError);
  });

  it('cannot unlock when no diary exists', async () => {
    const db = await newDb();
    await expect(Vault.unlock(db, 'x')).rejects.toThrow(/No diary/);
  });

  it('verifies the password', async () => {
    const { vault, password } = await createVault();
    expect(await vault.verifyPassword(password)).toBe(true);
    expect(await vault.verifyPassword('nope')).toBe(false);
  });
});

describe('recovery and passwords', () => {
  it('recovers with the recovery key and sets a new password', async () => {
    const { db, vault, recoveryKey, password } = await createVault();
    await vault.put(entry('e1', 'Keep me'));
    // typed sloppily: lower case, spaces instead of dashes
    const typed = recoveryKey.toLowerCase().replace(/-/g, ' ');
    const recovered = await Vault.recover(db, typed, 'brand new pass', OPTS);
    expect((await recovered.loadAll()).records[0]).toMatchObject({ id: 'e1', title: 'Keep me' });
    await expect(Vault.unlock(db, password)).rejects.toBeInstanceOf(WrongKeyError);
    expect((await (await Vault.unlock(db, 'brand new pass')).loadAll()).records).toHaveLength(1);
  });

  it('rejects a wrong recovery key', async () => {
    const { db } = await createVault();
    await expect(Vault.recover(db, '0000-0000-0000-0000-0000-0000-0000-0000', 'x', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
  });

  it('changes the password without touching the data', async () => {
    const { db, vault, password } = await createVault();
    await vault.put(entry('e1', 'Data'));
    await expect(vault.changePassword('wrong', 'next')).rejects.toBeInstanceOf(WrongKeyError);
    await vault.changePassword(password, 'next password');
    await expect(Vault.unlock(db, password)).rejects.toBeInstanceOf(WrongKeyError);
    const v2 = await Vault.unlock(db, 'next password');
    expect((await v2.loadAll()).records[0]).toMatchObject({ title: 'Data' });
  });

  it('makes a new recovery key and the old one stops working', async () => {
    const { db, vault, recoveryKey, password } = await createVault();
    await expect(vault.resetRecoveryKey('wrong')).rejects.toBeInstanceOf(WrongKeyError);
    const fresh = await vault.resetRecoveryKey(password);
    expect(fresh).not.toBe(recoveryKey);
    await expect(Vault.recover(db, recoveryKey, 'x', OPTS)).rejects.toBeInstanceOf(WrongKeyError);
    await Vault.recover(db, fresh, 'after reset', OPTS);
    await Vault.unlock(db, 'after reset');
  });
});

describe('records', () => {
  it('round-trips records through encryption', async () => {
    const { vault } = await createVault();
    const recs = [entry('e1', 'One'), entry('e2', 'Two'), note('n1', 'shopping list')];
    await vault.putMany(recs);
    const { records, failed } = await vault.loadAll();
    expect(failed).toBe(0);
    expect(records.sort((a, b) => a.id.localeCompare(b.id))).toEqual(recs.sort((a, b) => a.id.localeCompare(b.id)));
  });

  it('overwrites a record when saved again', async () => {
    const { vault } = await createVault();
    await vault.put(entry('e1', 'First', 1000));
    await vault.put(entry('e1', 'Second', 2000));
    const { records } = await vault.loadAll();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ title: 'Second' });
  });

  it('never stores readable text', async () => {
    const { db, vault, password } = await createVault('hunter2-password');
    await vault.put(entry('e1', 'Title', 1000, 'mysupersecretword'));
    await vault.putBlob('photo1', new TextEncoder().encode('secretphotobytes') as Uint8Array<ArrayBuffer>, 'image/jpeg');
    const rows = await db.getAll('records');
    expect(rows).toHaveLength(1);
    // Only the id, change time and "not yet synced" flag are readable; the rest is ciphertext.
    expect(Object.keys(rows[0]).sort()).toEqual(['data', 'dirty', 'id', 'updatedAt']);
    expect(asText(rows[0].data!.ct)).not.toContain('mysupersecretword');
    expect(asText(rows[0].data!.ct)).not.toContain('Title');
    const blob = await db.get('blobs', 'photo1');
    expect(asText(blob!.data.ct)).not.toContain('secretphotobytes');
    const meta = await db.get('meta', 'vault');
    const metaDump = JSON.stringify(meta, (_k, v) => (v instanceof Uint8Array ? asText(v) : v));
    expect(metaDump).not.toContain(password);
  });

  it('cannot decrypt a record moved to another id', async () => {
    const { db, vault } = await createVault();
    await vault.putMany([entry('a', 'A'), entry('b', 'B')]);
    const rowA = await db.get('records', 'a');
    await db.put('records', { id: 'b', updatedAt: 5, data: rowA!.data });
    const { records, failed } = await vault.loadAll();
    expect(failed).toBe(1);
    expect(records.map((r) => r.id)).toEqual(['a']);
  });

  it('deletes for good and leaves a tombstone', async () => {
    const { db, vault } = await createVault();
    await vault.putMany([entry('a', 'A'), entry('b', 'B')]);
    await vault.destroy(['a']);
    const row = await db.get('records', 'a');
    expect(row).toMatchObject({ id: 'a', tomb: true });
    expect(row!.data).toBeUndefined();
    expect((await vault.loadAll()).records.map((r) => r.id)).toEqual(['b']);
  });
});

describe('photos (blobs)', () => {
  it('stores, reads and deletes encrypted blobs', async () => {
    const { vault } = await createVault();
    const bytes = new Uint8Array(5000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    await vault.putBlob('p1', bytes, 'image/jpeg');
    const blob = await vault.getBlob('p1');
    expect(blob!.type).toBe('image/jpeg');
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);
    await vault.deleteBlobs(['p1']);
    expect(await vault.getBlob('p1')).toBeNull();
    expect(await vault.getBlob('missing')).toBeNull();
  });
});

describe('backup: export and restore', () => {
  it('restores a backup on a new device with the same password', async () => {
    const { vault, password, recoveryKey } = await createVault('backup-pass');
    await vault.putMany([entry('e1', 'PlaintextMarkerOne'), note('n1', 'PlaintextMarkerTwo')]);
    await vault.put(entry('gone', 'deleted'));
    await vault.destroy(['gone']);
    await vault.putBlob('p1', new Uint8Array([1, 2, 3, 4]), 'image/jpeg');

    const json = JSON.stringify(await vault.exportBackup());
    expect(json).not.toContain('PlaintextMarker');
    expect(json).not.toContain(password);
    const file = parseBackup(json);

    const db2 = await newDb();
    await Vault.restoreBackup(db2, file);
    expect(await Vault.hasVault(db2)).toBe(true);
    await expect(Vault.unlock(db2, 'wrong')).rejects.toBeInstanceOf(WrongKeyError);
    const v2 = await Vault.unlock(db2, password);
    const { records, failed } = await v2.loadAll();
    expect(failed).toBe(0);
    expect(records.map((r) => r.id).sort()).toEqual(['e1', 'n1']);
    expect((await db2.get('records', 'gone'))?.tomb).toBe(true);
    expect(new Uint8Array(await (await v2.getBlob('p1'))!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));

    // the recovery key travels with the backup too
    const db3 = await newDb();
    await Vault.restoreBackup(db3, file);
    await Vault.recover(db3, recoveryKey, 'new', OPTS);
  });

  it('refuses to restore over an existing diary', async () => {
    const { vault } = await createVault();
    const { db: other } = await createVault();
    await expect(Vault.restoreBackup(other, await vault.exportBackup())).rejects.toThrow(/already exists/);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json')).toThrow(BackupFormatError);
    expect(() => parseBackup('null')).toThrow(BackupFormatError);
    expect(() => parseBackup('{"app":"something-else","format":1}')).toThrow(BackupFormatError);
    expect(() => parseBackup('{"app":"my-private-diary","format":2,"meta":{},"records":[],"blobs":[]}')).toThrow(BackupFormatError);
  });
});

describe('backup: merge from another device', () => {
  it('merges with the other password: newest wins, deletions apply, photos copy over', async () => {
    const A = await createVault('alpha-pass');
    const B = await createVault('beta-pass');

    await A.vault.putMany([entry('x', 'old x', 1000), entry('y', 'mine is newer', 3000), entry('w', 'will be deleted', 1000)]);
    await B.vault.putMany([entry('x', 'new x', 2000), entry('y', 'older y', 2000), entry('z', 'only on B', 1500)]);
    await B.vault.destroy(['w']);
    await B.vault.putBlob('pB', new Uint8Array([9, 8, 7]), 'image/jpeg');

    const file = parseBackup(JSON.stringify(await B.vault.exportBackup()));
    await expect(A.vault.mergeBackup(file, 'alpha-pass')).rejects.toBeInstanceOf(WrongKeyError);

    const result = await A.vault.mergeBackup(file, 'beta-pass');
    expect(result).toEqual({ added: 1, updated: 2, unchanged: 1 });

    const byId = new Map((await A.vault.loadAll()).records.map((r) => [r.id, r]));
    expect(byId.get('x')).toMatchObject({ title: 'new x' });
    expect(byId.get('y')).toMatchObject({ title: 'mine is newer' });
    expect(byId.get('z')).toMatchObject({ title: 'only on B' });
    expect(byId.has('w')).toBe(false);
    expect(new Uint8Array(await (await A.vault.getBlob('pB'))!.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));

    // A's own password still opens everything afterwards
    const reopened = await Vault.unlock(A.db, 'alpha-pass');
    expect((await reopened.loadAll()).failed).toBe(0);
  });

  it('merging the same backup twice changes nothing the second time', async () => {
    const A = await createVault('a-pass');
    const B = await createVault('b-pass');
    await B.vault.put(entry('z', 'from B', 1500));
    const file = parseBackup(JSON.stringify(await B.vault.exportBackup()));
    expect(await A.vault.mergeBackup(file, 'b-pass')).toEqual({ added: 1, updated: 0, unchanged: 0 });
    expect(await A.vault.mergeBackup(file, 'b-pass')).toEqual({ added: 0, updated: 0, unchanged: 1 });
  });
});

describe('wipe', () => {
  it('removes everything from the device', async () => {
    const { db, vault } = await createVault();
    await vault.put(entry('e1', 'x'));
    await vault.putBlob('p', new Uint8Array([1]), 'image/jpeg');
    await Vault.wipe(db);
    expect(await Vault.hasVault(db)).toBe(false);
    expect(await db.count('records')).toBe(0);
    expect(await db.count('blobs')).toBe(0);
  });
});
