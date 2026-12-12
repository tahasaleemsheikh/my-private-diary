/**
 * Moves encrypted records and photos between this device and the sync server.
 * Nothing is decrypted for sending: the server gets exactly the ciphertext stored here.
 */
import { LIMITS, type SyncItem, type SyncItemOut } from '../../../shared/api';
import { fromB64, toB64 } from '../crypto';
import { blobIdsOf } from '../store';
import type { RemoteItem, StoredRecord, Vault } from '../vault';
import { ApiError, isApiError, type SyncApi } from './api';
import { loadSession, saveSession, type SyncSession } from './session';

export interface SyncResult {
  /** Records the server accepted from this device */
  pushed: number;
  /** Records received from the server */
  pulled: number;
  /** Records that changed on this device (the app should reload when > 0) */
  changed: number;
  blobsUp: number;
  blobsDown: number;
  /** Sync is not enabled for this account (trial over): nothing was uploaded. */
  needsPremium: boolean;
  /** Uploading photos stopped (storage full or a file too large). */
  blobError: 'payment_required' | 'too_large' | null;
  session: SyncSession;
}

export interface SyncOptions {
  /** Also move photos and voice notes (default true). */
  blobs?: boolean;
  /** Most photos to download in one run, so a sync stays short (default 40). */
  maxDownloads?: number;
}

const toItem = (r: StoredRecord): SyncItem =>
  r.tomb || !r.data
    ? { id: r.id, updatedAt: r.updatedAt, tomb: true }
    : { id: r.id, updatedAt: r.updatedAt, iv: toB64(r.data.iv), ct: toB64(r.data.ct) };

const fromItem = (it: SyncItem | SyncItemOut): RemoteItem =>
  it.tomb || !it.iv || !it.ct
    ? { id: it.id, updatedAt: it.updatedAt, tomb: true }
    : { id: it.id, updatedAt: it.updatedAt, data: { iv: fromB64(it.iv), ct: fromB64(it.ct) } };

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export class SyncEngine {
  private running: Promise<SyncResult> | null = null;

  /** `api` is the client without a token; the token comes from the stored session. */
  constructor(
    private readonly vault: Vault,
    private readonly api: SyncApi,
  ) {}

  get busy(): boolean {
    return this.running !== null;
  }

  /** Runs one sync. Calls made while one is running share its result. */
  sync(opts: SyncOptions = {}): Promise<SyncResult> {
    if (!this.running) {
      this.running = this.run(opts).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(opts: SyncOptions): Promise<SyncResult> {
    const vault = this.vault;
    const session = await loadSession(vault);
    if (!session) throw new ApiError('Not signed in', 'unauthorized', 401);
    const api = this.api.withToken(session.token);
    const result: SyncResult = {
      pushed: 0,
      pulled: 0,
      changed: 0,
      blobsUp: 0,
      blobsDown: 0,
      needsPremium: false,
      blobError: null,
      session,
    };

    // 1. Send what changed here.
    const dirty = await vault.getDirty();
    for (const batch of chunks(dirty, LIMITS.pushItems)) {
      let res;
      try {
        res = await api.push({ items: batch.map(toItem) });
      } catch (e) {
        if (isApiError(e, 'payment_required')) {
          result.needsPremium = true;
          break;
        }
        throw e;
      }
      const accepted = new Set(res.accepted);
      const conflictIds = new Set(res.conflicts.map((c) => c.id));
      // The server's copy wins for conflicts: stop treating ours as unsent, then take theirs.
      await vault.markClean(batch.filter((r) => accepted.has(r.id) || conflictIds.has(r.id)));
      result.changed += await vault.applyRemote(res.conflicts.map(fromItem));
      result.pushed += res.accepted.length;
    }

    // 2. Receive what changed elsewhere.
    let cursor = session.cursor;
    for (let guard = 0; guard < 10_000; guard++) {
      const res = await api.pull(cursor, LIMITS.pullLimit);
      result.changed += await vault.applyRemote(res.items.map(fromItem));
      result.pulled += res.items.length;
      cursor = Math.max(cursor, res.cursor);
      if (!res.more || res.items.length === 0) break;
    }

    // 3. Photos and voice notes.
    if (opts.blobs !== false) {
      if (!result.needsPremium) {
        for (const id of await vault.listUnsyncedBlobs()) {
          const blob = await vault.getRawBlob(id);
          if (!blob) continue;
          try {
            await api.putBlob(id, blob.mime, blob.data);
          } catch (e) {
            if (isApiError(e, 'payment_required')) {
              result.needsPremium = true;
              result.blobError = 'payment_required';
              break;
            }
            if (isApiError(e, 'too_large')) {
              result.blobError = 'too_large';
              break;
            }
            throw e;
          }
          await vault.markBlobSynced(id);
          result.blobsUp++;
        }
      }
      // Photos and voice notes removed here: remove the server copies too.
      const gone = await vault.pendingBlobDeletes();
      const deleted: string[] = [];
      try {
        for (const id of gone) {
          await api.deleteBlob(id);
          deleted.push(id);
        }
      } finally {
        if (deleted.length) await vault.clearBlobDeletes(deleted);
      }
      result.blobsDown = await this.downloadMissing(api, opts.maxDownloads ?? 40);
    }

    const next: SyncSession = { ...((await loadSession(vault)) ?? session), cursor, lastSyncAt: Date.now() };
    await saveSession(vault, next);
    result.session = next;
    return result;
  }

  /** Downloads photos that records here refer to but this device does not have yet. */
  private async downloadMissing(api: SyncApi, max: number): Promise<number> {
    const { records } = await this.vault.loadAll();
    const wanted = new Set(records.flatMap(blobIdsOf));
    if (!wanted.size) return 0;
    const local = new Set(await this.vault.listBlobIds());
    const missing = [...wanted].filter((id) => !local.has(id));
    if (!missing.length) return 0;
    const onServer = new Set((await api.listBlobs()).ids);
    // Thumbnails first, so lists fill in quickly.
    const todo = missing
      .filter((id) => onServer.has(id))
      .sort((a, b) => Number(b.startsWith('th_')) - Number(a.startsWith('th_')))
      .slice(0, max);
    let n = 0;
    for (const id of todo) {
      const blob = await api.getBlob(id);
      if (!blob) continue;
      await this.vault.putRawBlob(id, blob.mime, blob.data);
      n++;
    }
    return n;
  }
}
