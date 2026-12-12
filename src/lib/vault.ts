import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  type Bytes,
  type Sealed,
  PBKDF2_ITERATIONS,
  RECOVERY_ITERATIONS,
  WrongKeyError,
  deriveAccountKeys,
  deriveKey,
  exportDataKey,
  fromB64,
  generateRecoveryKey,
  importDataKey,
  normalizeRecoveryKey,
  randomBytes,
  seal,
  sealJson,
  toB64,
  unseal,
  unsealJson,
} from './crypto';
import type { AnyRecord } from './types';

/**
 * A key slot: the data key wrapped by a key derived from a secret.
 *  - kind undefined: PBKDF2 -> AES key directly (original local format)
 *  - kind 'hkdf':    PBKDF2 -> HKDF "mpd-wrap" (same format the sync account uses, see shared/api.ts)
 */
export interface KeySlot {
  salt: Bytes;
  iterations: number;
  wrapped: Sealed;
  kind?: 'hkdf';
}

export interface VaultMeta {
  version: 1;
  createdAt: number;
  password: KeySlot;
  recovery: KeySlot;
}

/** What is stored on disk for each record. Only id and updatedAt are readable. */
export interface StoredRecord {
  id: string;
  updatedAt: number;
  /** A tombstone marks a permanently deleted record (kept so sync knows). */
  tomb?: boolean;
  data?: Sealed;
  /** Changed on this device and not yet sent to the sync server. */
  dirty?: boolean;
}

export interface StoredBlob {
  id: string;
  mime: string;
  data: Sealed;
  /** Uploaded to the sync server. */
  synced?: boolean;
}

interface Schema extends DBSchema {
  /** 'vault' -> VaultMeta; other keys hold small settings (plain or sealed). */
  meta: { key: string; value: unknown };
  records: { key: string; value: StoredRecord };
  blobs: { key: string; value: StoredBlob };
}

export type DiaryDB = IDBPDatabase<Schema>;

export const DEFAULT_DB_NAME = 'my-private-diary';
export const BACKUP_APP_ID = 'my-private-diary';

export function openDiaryDB(name = DEFAULT_DB_NAME): Promise<DiaryDB> {
  return openDB<Schema>(name, 1, {
    upgrade(db) {
      db.createObjectStore('meta');
      db.createObjectStore('records', { keyPath: 'id' });
      db.createObjectStore('blobs', { keyPath: 'id' });
    },
  });
}

export interface VaultOptions {
  /** PBKDF2 iterations for the password. Lower only in tests. */
  iterations?: number;
  recoveryIterations?: number;
}

type Opts = Required<VaultOptions>;

function resolveOpts(o: VaultOptions = {}): Opts {
  return {
    iterations: o.iterations ?? PBKDF2_ITERATIONS,
    recoveryIterations: o.recoveryIterations ?? RECOVERY_ITERATIONS,
  };
}

const KEY_AAD = 'data-key';
const BLOB_DELETES = 'plain:blob-deletes';

async function makeSlot(secret: string, raw: Bytes, iterations: number): Promise<KeySlot> {
  const salt = randomBytes(16);
  const kek = await deriveKey(secret, salt, iterations);
  return { salt, iterations, wrapped: await seal(kek, raw, KEY_AAD) };
}

/** Builds an account-format slot. Also returns the authKey that proves the secret to the server. */
export async function makeAccountSlot(
  secret: string,
  raw: Bytes,
  iterations: number,
  salt: Bytes = randomBytes(16),
): Promise<{ slot: KeySlot; authKey: Bytes }> {
  const { authKey, wrapKey } = await deriveAccountKeys(secret, salt, iterations);
  return { slot: { salt, iterations, kind: 'hkdf', wrapped: await seal(wrapKey, raw, KEY_AAD) }, authKey };
}

/** Opens a slot and returns the raw data key. Throws WrongKeyError. */
export async function openSlot(secret: string, slot: KeySlot): Promise<Bytes> {
  const kek =
    slot.kind === 'hkdf'
      ? (await deriveAccountKeys(secret, slot.salt, slot.iterations)).wrapKey
      : await deriveKey(secret, slot.salt, slot.iterations);
  return unseal(kek, slot.wrapped, KEY_AAD);
}

async function getMeta(db: DiaryDB): Promise<VaultMeta> {
  const meta = (await db.get('meta', 'vault')) as VaultMeta | undefined;
  if (!meta) throw new Error('No diary on this device yet');
  return meta;
}

// ---------------------------------------------------------------------------
// Slot <-> JSON (backups and the sync server use base64)

export interface SlotJSON {
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
  kind?: 'hkdf';
}

export const slotToJSON = (s: KeySlot): SlotJSON => ({
  salt: toB64(s.salt),
  iterations: s.iterations,
  iv: toB64(s.wrapped.iv),
  ct: toB64(s.wrapped.ct),
  ...(s.kind ? { kind: s.kind } : {}),
});

export const slotFromJSON = (s: SlotJSON): KeySlot => ({
  salt: fromB64(s.salt),
  iterations: s.iterations,
  wrapped: { iv: fromB64(s.iv), ct: fromB64(s.ct) },
  ...(s.kind ? { kind: s.kind } : {}),
});

// ---------------------------------------------------------------------------
// Backup file (JSON). Everything inside stays encrypted.

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  format: 1;
  exportedAt: number;
  meta: { version: 1; createdAt: number; password: SlotJSON; recovery: SlotJSON };
  records: { id: string; updatedAt: number; tomb?: boolean; iv?: string; ct?: string }[];
  blobs: { id: string; mime: string; iv: string; ct: string }[];
}

export class BackupFormatError extends Error {
  constructor(message = 'This file is not a diary backup') {
    super(message);
    this.name = 'BackupFormatError';
  }
}

export function parseBackup(text: string): BackupFile {
  let data: BackupFile;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupFormatError();
  }
  if (
    !data ||
    data.app !== BACKUP_APP_ID ||
    data.format !== 1 ||
    !data.meta?.password ||
    !data.meta?.recovery ||
    !Array.isArray(data.records) ||
    !Array.isArray(data.blobs)
  ) {
    throw new BackupFormatError();
  }
  return data;
}

export interface MergeResult {
  added: number;
  updated: number;
  unchanged: number;
}

/** A record as exchanged with the sync server. */
export interface RemoteItem {
  id: string;
  updatedAt: number;
  tomb?: boolean;
  data?: Sealed;
}

// ---------------------------------------------------------------------------

export class Vault {
  private constructor(
    readonly db: DiaryDB,
    private key: CryptoKey,
    private opts: Opts,
  ) {}

  static async hasVault(db: DiaryDB): Promise<boolean> {
    return (await db.count('meta', 'vault')) > 0;
  }

  /** Creates a new encrypted diary. Returns the recovery key, shown to the user once. */
  static async create(
    db: DiaryDB,
    password: string,
    options?: VaultOptions,
  ): Promise<{ vault: Vault; recoveryKey: string }> {
    if (await Vault.hasVault(db)) throw new Error('A diary already exists on this device');
    const opts = resolveOpts(options);
    const raw = randomBytes(32);
    const recoveryKey = generateRecoveryKey();
    const meta: VaultMeta = {
      version: 1,
      createdAt: Date.now(),
      password: await makeSlot(password, raw, opts.iterations),
      recovery: await makeSlot(normalizeRecoveryKey(recoveryKey), raw, opts.recoveryIterations),
    };
    await db.put('meta', meta, 'vault');
    const key = await importDataKey(raw);
    raw.fill(0);
    return { vault: new Vault(db, key, opts), recoveryKey };
  }

  /**
   * Creates this device's diary from an existing data key (signing in to a sync account
   * on a new device). The slots usually come straight from the server.
   */
  static async createFromKey(
    db: DiaryDB,
    raw: Bytes,
    passwordSlot: KeySlot,
    recoverySlot: KeySlot,
    options?: VaultOptions,
  ): Promise<Vault> {
    if (await Vault.hasVault(db)) throw new Error('A diary already exists on this device');
    await db.put('meta', { version: 1, createdAt: Date.now(), password: passwordSlot, recovery: recoverySlot } satisfies VaultMeta, 'vault');
    return new Vault(db, await importDataKey(raw), resolveOpts(options));
  }

  /** Throws WrongKeyError if the password is wrong. */
  static async unlock(db: DiaryDB, password: string, options?: VaultOptions): Promise<Vault> {
    const meta = await getMeta(db);
    const raw = await openSlot(password, meta.password);
    const key = await importDataKey(raw);
    raw.fill(0);
    return new Vault(db, key, resolveOpts(options));
  }

  /** Unlocks with a key that wraps the data key (e.g. derived from a fingerprint). Throws WrongKeyError. */
  static async unlockWithWrapKey(db: DiaryDB, kek: CryptoKey, wrapped: Sealed, options?: VaultOptions): Promise<Vault> {
    const raw = await unseal(kek, wrapped, KEY_AAD);
    const key = await importDataKey(raw);
    raw.fill(0);
    return new Vault(db, key, resolveOpts(options));
  }

  /** Unlock with the recovery key and set a new password. */
  static async recover(
    db: DiaryDB,
    recoveryKey: string,
    newPassword: string,
    options?: VaultOptions,
  ): Promise<Vault> {
    const opts = resolveOpts(options);
    const meta = await getMeta(db);
    const raw = await openSlot(normalizeRecoveryKey(recoveryKey), meta.recovery);
    meta.password =
      meta.password.kind === 'hkdf'
        ? (await makeAccountSlot(newPassword, raw, opts.iterations)).slot
        : await makeSlot(newPassword, raw, opts.iterations);
    await db.put('meta', meta, 'vault');
    const key = await importDataKey(raw);
    raw.fill(0);
    return new Vault(db, key, opts);
  }

  /** Puts a backup into an empty device. The user then unlocks with the backup's password. */
  static async restoreBackup(db: DiaryDB, file: BackupFile): Promise<void> {
    if (await Vault.hasVault(db)) throw new Error('A diary already exists on this device');
    const tx = db.transaction(['meta', 'records', 'blobs'], 'readwrite');
    await tx.objectStore('meta').put(
      {
        version: 1,
        createdAt: file.meta.createdAt,
        password: slotFromJSON(file.meta.password),
        recovery: slotFromJSON(file.meta.recovery),
      } satisfies VaultMeta,
      'vault',
    );
    for (const r of file.records) {
      await tx.objectStore('records').put(
        r.tomb || !r.iv || !r.ct
          ? { id: r.id, updatedAt: r.updatedAt, tomb: true, dirty: true }
          : { id: r.id, updatedAt: r.updatedAt, data: { iv: fromB64(r.iv), ct: fromB64(r.ct) }, dirty: true },
      );
    }
    for (const b of file.blobs) {
      await tx.objectStore('blobs').put({ id: b.id, mime: b.mime, data: { iv: fromB64(b.iv), ct: fromB64(b.ct) } });
    }
    await tx.done;
  }

  /** Deletes everything on this device. */
  static async wipe(db: DiaryDB): Promise<void> {
    const tx = db.transaction(['meta', 'records', 'blobs'], 'readwrite');
    await Promise.all([tx.objectStore('meta').clear(), tx.objectStore('records').clear(), tx.objectStore('blobs').clear()]);
    await tx.done;
  }

  // -- keys -----------------------------------------------------------------

  async getMeta(): Promise<VaultMeta> {
    return getMeta(this.db);
  }

  /** The raw data key. Only for wrapping it (sync account, fingerprint); never store it. */
  exportRawKey(): Promise<Bytes> {
    return exportDataKey(this.key);
  }

  /** Wraps the data key with another key (e.g. one derived from a fingerprint). */
  async wrapDataKey(kek: CryptoKey): Promise<Sealed> {
    const raw = await this.exportRawKey();
    try {
      return await seal(kek, raw, KEY_AAD);
    } finally {
      raw.fill(0);
    }
  }

  async verifyPassword(password: string): Promise<boolean> {
    try {
      const raw = await openSlot(password, (await getMeta(this.db)).password);
      raw.fill(0);
      return true;
    } catch (e) {
      if (e instanceof WrongKeyError) return false;
      throw e;
    }
  }

  async changePassword(current: string, next: string): Promise<void> {
    const meta = await getMeta(this.db);
    const raw = await openSlot(current, meta.password);
    meta.password =
      meta.password.kind === 'hkdf'
        ? (await makeAccountSlot(next, raw, this.opts.iterations)).slot
        : await makeSlot(next, raw, this.opts.iterations);
    raw.fill(0);
    await this.db.put('meta', meta, 'vault');
  }

  /** Replaces the password and recovery slots (used when joining a sync account). */
  async setSlots(password: KeySlot, recovery: KeySlot): Promise<void> {
    const meta = await getMeta(this.db);
    await this.db.put('meta', { ...meta, password, recovery } satisfies VaultMeta, 'vault');
  }

  /** Makes a new recovery key; the old one stops working. */
  async resetRecoveryKey(password: string): Promise<string> {
    const meta = await getMeta(this.db);
    const raw = await openSlot(password, meta.password);
    const recoveryKey = generateRecoveryKey();
    meta.recovery = await makeSlot(normalizeRecoveryKey(recoveryKey), raw, this.opts.recoveryIterations);
    raw.fill(0);
    await this.db.put('meta', meta, 'vault');
    return recoveryKey;
  }

  /**
   * Re-encrypts everything on this device with another data key (joining a sync account
   * whose key differs from this device's). Every record and photo becomes "not yet synced".
   */
  async adoptKey(raw: Bytes, passwordSlot: KeySlot, recoverySlot: KeySlot): Promise<void> {
    const newKey = await importDataKey(raw);
    const rows = await this.db.getAll('records');
    const blobs = await this.db.getAll('blobs');
    const outRows: StoredRecord[] = [];
    for (const r of rows) {
      if (r.tomb || !r.data) {
        outRows.push({ ...r, dirty: true });
        continue;
      }
      const plain = await unseal(this.key, r.data, r.id);
      outRows.push({ id: r.id, updatedAt: r.updatedAt, data: await seal(newKey, plain, r.id), dirty: true });
    }
    const outBlobs: StoredBlob[] = [];
    for (const b of blobs) {
      const plain = await unseal(this.key, b.data, 'blob:' + b.id);
      outBlobs.push({ id: b.id, mime: b.mime, data: await seal(newKey, plain, 'blob:' + b.id), synced: false });
    }
    const meta = await getMeta(this.db);
    const tx = this.db.transaction(['meta', 'records', 'blobs'], 'readwrite');
    for (const r of outRows) await tx.objectStore('records').put(r);
    for (const b of outBlobs) await tx.objectStore('blobs').put(b);
    await tx.objectStore('meta').put({ ...meta, password: passwordSlot, recovery: recoverySlot } satisfies VaultMeta, 'vault');
    await tx.done;
    this.key = newKey;
  }

  // -- small settings stored beside the diary --------------------------------

  /** Encrypted value in the meta store (e.g. the sync session). */
  async getSecret<T>(name: string): Promise<T | null> {
    const sealed = (await this.db.get('meta', 'secret:' + name)) as Sealed | undefined;
    if (!sealed) return null;
    try {
      return await unsealJson<T>(this.key, sealed, 'meta:' + name);
    } catch {
      return null;
    }
  }

  async setSecret(name: string, value: unknown): Promise<void> {
    await this.db.put('meta', await sealJson(this.key, value, 'meta:' + name), 'secret:' + name);
  }

  async deleteSecret(name: string): Promise<void> {
    await this.db.delete('meta', 'secret:' + name);
  }

  /** Unencrypted value in the meta store, readable while locked (e.g. fingerprint slot). */
  static async getPlain<T>(db: DiaryDB, name: string): Promise<T | null> {
    return ((await db.get('meta', 'plain:' + name)) as T | undefined) ?? null;
  }

  static async setPlain(db: DiaryDB, name: string, value: unknown): Promise<void> {
    await db.put('meta', value, 'plain:' + name);
  }

  static async deletePlain(db: DiaryDB, name: string): Promise<void> {
    await db.delete('meta', 'plain:' + name);
  }

  // -- records --------------------------------------------------------------

  async loadAll(): Promise<{ records: AnyRecord[]; failed: number }> {
    const rows = await this.db.getAll('records');
    const records: AnyRecord[] = [];
    let failed = 0;
    for (const row of rows) {
      if (row.tomb || !row.data) continue;
      try {
        records.push(await unsealJson<AnyRecord>(this.key, row.data, row.id));
      } catch {
        failed++;
      }
    }
    return { records, failed };
  }

  async put(rec: AnyRecord): Promise<void> {
    await this.putMany([rec]);
  }

  async putMany(recs: AnyRecord[]): Promise<void> {
    if (!recs.length) return;
    const rows: StoredRecord[] = [];
    for (const rec of recs) {
      rows.push({ id: rec.id, updatedAt: rec.updatedAt, data: await sealJson(this.key, rec, rec.id), dirty: true });
    }
    const tx = this.db.transaction('records', 'readwrite');
    for (const row of rows) await tx.store.put(row);
    await tx.done;
  }

  /** Permanently deletes a record (leaves a tombstone without content). */
  async destroy(ids: string[]): Promise<void> {
    const tx = this.db.transaction('records', 'readwrite');
    const now = Date.now();
    for (const id of ids) await tx.store.put({ id, updatedAt: now, tomb: true, dirty: true });
    await tx.done;
  }

  // -- sync support ---------------------------------------------------------

  /** Records changed on this device that the server has not seen yet. */
  async getDirty(): Promise<StoredRecord[]> {
    return (await this.db.getAll('records')).filter((r) => r.dirty);
  }

  /** Marks pushed records clean, unless they changed again while the push was in flight. */
  async markClean(sent: { id: string; updatedAt: number }[]): Promise<void> {
    const tx = this.db.transaction('records', 'readwrite');
    for (const s of sent) {
      const row = await tx.store.get(s.id);
      if (row && row.dirty && row.updatedAt === s.updatedAt) await tx.store.put({ ...row, dirty: false });
    }
    await tx.done;
  }

  /**
   * Applies records from the server. Newest wins; a local unsent change that is newer is kept.
   * Returns the number of records that changed on this device.
   */
  async applyRemote(items: RemoteItem[]): Promise<number> {
    if (!items.length) return 0;
    let changed = 0;
    const tx = this.db.transaction('records', 'readwrite');
    for (const it of items) {
      const mine = await tx.store.get(it.id);
      if (mine) {
        if (mine.dirty && mine.updatedAt >= it.updatedAt) continue;
        if (!mine.dirty && mine.updatedAt === it.updatedAt && !!mine.tomb === !!it.tomb) continue;
      }
      await tx.store.put(
        it.tomb || !it.data
          ? { id: it.id, updatedAt: it.updatedAt, tomb: true, dirty: false }
          : { id: it.id, updatedAt: it.updatedAt, data: it.data, dirty: false },
      );
      changed++;
    }
    await tx.done;
    return changed;
  }

  async listBlobIds(): Promise<string[]> {
    return (await this.db.getAllKeys('blobs')) as string[];
  }

  async listUnsyncedBlobs(): Promise<string[]> {
    return (await this.db.getAll('blobs')).filter((b) => !b.synced).map((b) => b.id);
  }

  async hasBlob(id: string): Promise<boolean> {
    return (await this.db.count('blobs', id)) > 0;
  }

  /** The encrypted bytes of a photo, as uploaded to the server. */
  async getRawBlob(id: string): Promise<{ mime: string; data: Sealed } | null> {
    const row = await this.db.get('blobs', id);
    return row ? { mime: row.mime, data: row.data } : null;
  }

  async putRawBlob(id: string, mime: string, data: Sealed): Promise<void> {
    await this.db.put('blobs', { id, mime, data, synced: true });
  }

  async markBlobSynced(id: string): Promise<void> {
    const row = await this.db.get('blobs', id);
    if (row) await this.db.put('blobs', { ...row, synced: true });
  }

  // -- blobs (photos, audio) ------------------------------------------------

  async putBlob(id: string, bytes: Bytes, mime: string): Promise<void> {
    const data = await seal(this.key, bytes, 'blob:' + id);
    await this.db.put('blobs', { id, mime, data, synced: false });
  }

  async getBlob(id: string): Promise<Blob | null> {
    const row = await this.db.get('blobs', id);
    if (!row) return null;
    const bytes = await unseal(this.key, row.data, 'blob:' + id);
    return new Blob([bytes], { type: row.mime });
  }

  /** Deletes photos/audio here and remembers them so sync can delete the server copies too. */
  async deleteBlobs(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const tx = this.db.transaction(['blobs', 'meta'], 'readwrite');
    for (const id of ids) await tx.objectStore('blobs').delete(id);
    const pending = new Set(((await tx.objectStore('meta').get(BLOB_DELETES)) as string[] | undefined) ?? []);
    for (const id of ids) pending.add(id);
    await tx.objectStore('meta').put([...pending], BLOB_DELETES);
    await tx.done;
  }

  /** Photos/audio deleted on this device whose server copies still need deleting. */
  async pendingBlobDeletes(): Promise<string[]> {
    return ((await this.db.get('meta', BLOB_DELETES)) as string[] | undefined) ?? [];
  }

  async clearBlobDeletes(done: string[]): Promise<void> {
    const tx = this.db.transaction('meta', 'readwrite');
    const left = (((await tx.store.get(BLOB_DELETES)) as string[] | undefined) ?? []).filter((id) => !done.includes(id));
    await tx.store.put(left, BLOB_DELETES);
    await tx.done;
  }

  // -- backup ---------------------------------------------------------------

  async exportBackup(): Promise<BackupFile> {
    const meta = await getMeta(this.db);
    const records = await this.db.getAll('records');
    const blobs = await this.db.getAll('blobs');
    return {
      app: BACKUP_APP_ID,
      format: 1,
      exportedAt: Date.now(),
      meta: {
        version: 1,
        createdAt: meta.createdAt,
        password: slotToJSON(meta.password),
        recovery: slotToJSON(meta.recovery),
      },
      records: records.map((r) =>
        r.tomb || !r.data
          ? { id: r.id, updatedAt: r.updatedAt, tomb: true }
          : { id: r.id, updatedAt: r.updatedAt, iv: toB64(r.data.iv), ct: toB64(r.data.ct) },
      ),
      blobs: blobs.map((b) => ({ id: b.id, mime: b.mime, iv: toB64(b.data.iv), ct: toB64(b.data.ct) })),
    };
  }

  /**
   * Merges a backup (possibly from another device with a different password) into this diary.
   * For each item the newest version wins. Throws WrongKeyError if the password is wrong.
   */
  async mergeBackup(file: BackupFile, password: string): Promise<MergeResult> {
    const raw = await openSlot(password, slotFromJSON(file.meta.password));
    const theirKey = await importDataKey(raw);
    raw.fill(0);

    const result: MergeResult = { added: 0, updated: 0, unchanged: 0 };
    const toWrite: StoredRecord[] = [];
    for (const r of file.records) {
      const mine = await this.db.get('records', r.id);
      if (mine && mine.updatedAt >= r.updatedAt) {
        result.unchanged++;
        continue;
      }
      if (r.tomb || !r.iv || !r.ct) {
        if (mine && !mine.tomb) result.updated++;
        else result.unchanged++;
        toWrite.push({ id: r.id, updatedAt: r.updatedAt, tomb: true, dirty: true });
        continue;
      }
      const rec = await unsealJson<AnyRecord>(theirKey, { iv: fromB64(r.iv), ct: fromB64(r.ct) }, r.id);
      toWrite.push({ id: r.id, updatedAt: r.updatedAt, data: await sealJson(this.key, rec, r.id), dirty: true });
      if (mine && !mine.tomb) result.updated++;
      else result.added++;
    }

    const blobsToWrite: StoredBlob[] = [];
    for (const b of file.blobs) {
      if ((await this.db.count('blobs', b.id)) > 0) continue;
      const bytes = await unseal(theirKey, { iv: fromB64(b.iv), ct: fromB64(b.ct) }, 'blob:' + b.id);
      blobsToWrite.push({ id: b.id, mime: b.mime, data: await seal(this.key, bytes, 'blob:' + b.id), synced: false });
    }

    const tx = this.db.transaction(['records', 'blobs'], 'readwrite');
    for (const row of toWrite) await tx.objectStore('records').put(row);
    for (const row of blobsToWrite) await tx.objectStore('blobs').put(row);
    await tx.done;
    return result;
  }
}
