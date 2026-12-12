import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  type Bytes,
  type Sealed,
  PBKDF2_ITERATIONS,
  RECOVERY_ITERATIONS,
  WrongKeyError,
  deriveKey,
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

export interface KeySlot {
  salt: Bytes;
  iterations: number;
  wrapped: Sealed;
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
  /** A tombstone marks a permanently deleted record (kept so future sync knows). */
  tomb?: boolean;
  data?: Sealed;
}

export interface StoredBlob {
  id: string;
  mime: string;
  data: Sealed;
}

interface Schema extends DBSchema {
  meta: { key: string; value: VaultMeta };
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

async function makeSlot(secret: string, raw: Bytes, iterations: number): Promise<KeySlot> {
  const salt = randomBytes(16);
  const kek = await deriveKey(secret, salt, iterations);
  return { salt, iterations, wrapped: await seal(kek, raw, KEY_AAD) };
}

async function openSlot(secret: string, slot: KeySlot): Promise<Bytes> {
  const kek = await deriveKey(secret, slot.salt, slot.iterations);
  return unseal(kek, slot.wrapped, KEY_AAD);
}

async function getMeta(db: DiaryDB): Promise<VaultMeta> {
  const meta = await db.get('meta', 'vault');
  if (!meta) throw new Error('No diary on this device yet');
  return meta;
}

// ---------------------------------------------------------------------------
// Backup file (JSON). Everything inside stays encrypted.

interface SlotJSON {
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
}

export interface BackupFile {
  app: typeof BACKUP_APP_ID;
  format: 1;
  exportedAt: number;
  meta: { version: 1; createdAt: number; password: SlotJSON; recovery: SlotJSON };
  records: { id: string; updatedAt: number; tomb?: boolean; iv?: string; ct?: string }[];
  blobs: { id: string; mime: string; iv: string; ct: string }[];
}

const slotToJSON = (s: KeySlot): SlotJSON => ({
  salt: toB64(s.salt),
  iterations: s.iterations,
  iv: toB64(s.wrapped.iv),
  ct: toB64(s.wrapped.ct),
});

const slotFromJSON = (s: SlotJSON): KeySlot => ({
  salt: fromB64(s.salt),
  iterations: s.iterations,
  wrapped: { iv: fromB64(s.iv), ct: fromB64(s.ct) },
});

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

  /** Throws WrongKeyError if the password is wrong. */
  static async unlock(db: DiaryDB, password: string, options?: VaultOptions): Promise<Vault> {
    const meta = await getMeta(db);
    const raw = await openSlot(password, meta.password);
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
    meta.password = await makeSlot(newPassword, raw, opts.iterations);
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
      },
      'vault',
    );
    for (const r of file.records) {
      await tx.objectStore('records').put(
        r.tomb || !r.iv || !r.ct
          ? { id: r.id, updatedAt: r.updatedAt, tomb: true }
          : { id: r.id, updatedAt: r.updatedAt, data: { iv: fromB64(r.iv), ct: fromB64(r.ct) } },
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
    meta.password = await makeSlot(next, raw, this.opts.iterations);
    raw.fill(0);
    await this.db.put('meta', meta, 'vault');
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
      rows.push({ id: rec.id, updatedAt: rec.updatedAt, data: await sealJson(this.key, rec, rec.id) });
    }
    const tx = this.db.transaction('records', 'readwrite');
    for (const row of rows) await tx.store.put(row);
    await tx.done;
  }

  /** Permanently deletes a record (leaves a tombstone without content). */
  async destroy(ids: string[]): Promise<void> {
    const tx = this.db.transaction('records', 'readwrite');
    const now = Date.now();
    for (const id of ids) await tx.store.put({ id, updatedAt: now, tomb: true });
    await tx.done;
  }

  // -- blobs (photos) -------------------------------------------------------

  async putBlob(id: string, bytes: Bytes, mime: string): Promise<void> {
    const data = await seal(this.key, bytes, 'blob:' + id);
    await this.db.put('blobs', { id, mime, data });
  }

  async getBlob(id: string): Promise<Blob | null> {
    const row = await this.db.get('blobs', id);
    if (!row) return null;
    const bytes = await unseal(this.key, row.data, 'blob:' + id);
    return new Blob([bytes], { type: row.mime });
  }

  async deleteBlobs(ids: string[]): Promise<void> {
    const tx = this.db.transaction('blobs', 'readwrite');
    for (const id of ids) await tx.store.delete(id);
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
        toWrite.push({ id: r.id, updatedAt: r.updatedAt, tomb: true });
        continue;
      }
      const rec = await unsealJson<AnyRecord>(theirKey, { iv: fromB64(r.iv), ct: fromB64(r.ct) }, r.id);
      toWrite.push({ id: r.id, updatedAt: r.updatedAt, data: await sealJson(this.key, rec, r.id) });
      if (mine && !mine.tomb) result.updated++;
      else result.added++;
    }

    const blobsToWrite: StoredBlob[] = [];
    for (const b of file.blobs) {
      if ((await this.db.count('blobs', b.id)) > 0) continue;
      const bytes = await unseal(theirKey, { iv: fromB64(b.iv), ct: fromB64(b.ct) }, 'blob:' + b.id);
      blobsToWrite.push({ id: b.id, mime: b.mime, data: await seal(this.key, bytes, 'blob:' + b.id) });
    }

    const tx = this.db.transaction(['records', 'blobs'], 'readwrite');
    for (const row of toWrite) await tx.objectStore('records').put(row);
    for (const row of blobsToWrite) await tx.objectStore('blobs').put(row);
    await tx.done;
    return result;
  }
}
