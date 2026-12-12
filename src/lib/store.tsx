import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { WrongKeyError } from './crypto';
import { todayStr } from './dates';
import { currencyDigits } from './money';
import { DEFAULT_JOURNAL_ID, SETTINGS_ID, TRASH_DAYS, defaultJournal, defaultSettings } from './defaults';
import { renewPin } from './pin';
import { dueRecurring } from './recurring';
import type { AnyRecord, Entry, Expense, Goal, Journal, Note, Recurring, Settings, Transfer, Wallet } from './types';

/** Fired on window after anything is saved on this device (the sync engine listens). */
export const CHANGED_EVENT = 'diary:changed';

/** Encrypted files (photos with thumbnails, voice notes, receipts) that belong to a record. */
export function blobIdsOf(r: AnyRecord): string[] {
  const photos = r.kind === 'entry' ? r.photos : r.kind === 'expense' ? (r.photos ?? []) : [];
  const ids = photos.flatMap((p) => [p.id, 'th_' + p.id]);
  if (r.kind === 'entry') ids.push(...(r.audio ?? []).map((a) => a.id));
  return ids;
}
import { Vault, openDiaryDB, type BackupFile, type DiaryDB, type MergeResult } from './vault';

export type Status = 'loading' | 'welcome' | 'locked' | 'unlocked' | 'error';

export interface DiaryApi {
  status: Status;
  error: string | null;
  vault: Vault | null;
  settings: Settings;
  journals: Journal[];
  /** Not deleted, newest first */
  entries: Entry[];
  /** Not deleted, newest first */
  expenses: Expense[];
  /** Not deleted, pinned first then recently edited */
  notes: Note[];
  recurring: Recurring[];
  wallets: Wallet[];
  /** Newest first */
  transfers: Transfer[];
  goals: Goal[];
  /** Items in the trash, most recently deleted first */
  trash: AnyRecord[];
  get(id: string): AnyRecord | undefined;
  /** Records that could not be decrypted (should be 0). */
  failedCount: number;

  /** Step 1 of setup. The diary is created but stays closed until finishSetup. */
  createVault(password: string): Promise<string>;
  /** Step 2 of setup, after the user saved the recovery key. */
  finishSetup(patch: Partial<Settings>): Promise<void>;
  /** Throws WrongKeyError on a wrong password. */
  unlock(password: string): Promise<void>;
  recover(recoveryKey: string, newPassword: string): Promise<void>;
  /** Restores a backup into an empty device; the user then unlocks it. */
  restoreBackup(file: BackupFile): Promise<void>;
  mergeBackup(file: BackupFile, password: string): Promise<MergeResult>;
  /** Opens an already-unlocked vault (sign-in on a new device, fingerprint unlock). */
  openVault(vault: Vault): Promise<void>;
  /** Re-reads everything from disk (after sync brought changes). */
  reload(): Promise<void>;
  /** The local database, also while locked (for fingerprint unlock, sync sign-in). */
  getDb(): DiaryDB;
  lock(): Promise<void>;

  /** Saves (creates or updates) a record; sets updatedAt. */
  save<T extends AnyRecord>(rec: T): Promise<T>;
  saveMany(recs: AnyRecord[]): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<void>;
  /**
   * Switches currency, keeping every amount's written value (Rs 1,250 -> $1,250.00).
   * Needed because currencies store different numbers of decimals.
   */
  changeCurrency(code: string): Promise<void>;
  moveToTrash(id: string): Promise<void>;
  restoreFromTrash(id: string): Promise<void>;
  /** Permanently deletes records (and an entry's photos). */
  deleteForever(ids: string[]): Promise<void>;
  wipeEverything(): Promise<void>;

  /** Editors register a function that saves unsaved work before the app locks. */
  registerFlush(fn: () => Promise<void> | void): () => void;
}

const Ctx = createContext<DiaryApi | null>(null);

export function useDiary(): DiaryApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDiary must be used inside <DiaryProvider>');
  return v;
}

const THEME_KEY = 'diary-theme';
const ACCENT_KEY = 'diary-accent';

/** Theme is kept outside the encrypted diary so the lock screen can use it. */
export function applyTheme(theme: Settings['theme'], accent: Settings['accent']): void {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = accent;
  try {
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    /* private mode */
  }
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#141416' : '#f6f5f2');
}

export function applyStoredTheme(): void {
  let theme: Settings['theme'] = 'system';
  let accent: Settings['accent'] = 'indigo';
  try {
    theme = (localStorage.getItem(THEME_KEY) as Settings['theme']) || 'system';
    accent = (localStorage.getItem(ACCENT_KEY) as Settings['accent']) || 'indigo';
  } catch {
    /* ignore */
  }
  applyTheme(theme, accent);
}

export function DiaryProvider({ children, dbName }: { children: ReactNode; dbName?: string }) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string | null>(null);
  const [vault, setVault] = useState<Vault | null>(null);
  const [records, setRecords] = useState<Map<string, AnyRecord>>(() => new Map());
  const [failedCount, setFailedCount] = useState(0);

  const dbRef = useRef<DiaryDB | null>(null);
  const vaultRef = useRef<Vault | null>(null);
  const pendingVault = useRef<Vault | null>(null);
  const flushers = useRef(new Set<() => Promise<void> | void>());
  const channel = useRef<BroadcastChannel | null>(null);

  // Open the database and find out whether a diary exists.
  useEffect(() => {
    let cancelled = false;
    openDiaryDB(dbName)
      .then(async (db) => {
        dbRef.current = db;
        const exists = await Vault.hasVault(db);
        if (!cancelled) setStatus(exists ? 'locked' : 'welcome');
      })
      .catch((e) => {
        console.error(e);
        if (!cancelled) {
          setError('This browser cannot store data. Private/incognito mode may block it.');
          setStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [dbName]);

  const db = () => {
    if (!dbRef.current) throw new Error('Database not ready');
    return dbRef.current;
  };

  const requireVault = () => {
    if (!vaultRef.current) throw new Error('The diary is locked');
    return vaultRef.current;
  };

  const notifyOtherTabs = () => {
    channel.current?.postMessage('changed');
    window.dispatchEvent(new Event(CHANGED_EVENT));
  };

  /** Loads and decrypts everything, then does housekeeping (defaults, trash, recurring). */
  const open = useCallback(async (v: Vault, patch?: Partial<Settings>) => {
    const { records: list, failed } = await v.loadAll();
    const map = new Map(list.map((r) => [r.id, r]));
    const now = Date.now();
    const writes: AnyRecord[] = [];

    const stored = map.get(SETTINGS_ID) as Settings | undefined;
    const settings: Settings = { ...defaultSettings(now), ...stored, ...patch };
    if (!stored || patch) {
      settings.updatedAt = now;
      writes.push(settings);
    }
    if (![...map.values()].some((r) => r.kind === 'journal')) writes.push(defaultJournal(now));

    // Empty old trash.
    const cutoff = now - TRASH_DAYS * 86_400_000;
    const expired = [...map.values()].filter((r) => r.deletedAt && r.deletedAt < cutoff);
    if (expired.length) {
      const photoIds = expired.flatMap(blobIdsOf);
      await v.destroy(expired.map((r) => r.id));
      if (photoIds.length) await v.deleteBlobs(photoIds);
      for (const r of expired) map.delete(r.id);
    }

    // Recurring expenses that are due.
    const rules = [...map.values()].filter((r): r is Recurring => r.kind === 'recurring');
    const due = dueRecurring(rules, todayStr(), now);
    writes.push(...due.expenses.filter((x) => !map.has(x.id)), ...due.rules);

    if (writes.length) {
      await v.putMany(writes);
      for (const w of writes) map.set(w.id, w);
    }

    vaultRef.current = v;
    setVault(v);
    setRecords(map);
    setFailedCount(failed);
    applyTheme(settings.theme, settings.accent);
    setStatus('unlocked');
  }, []);

  const reload = useCallback(async () => {
    const v = vaultRef.current;
    if (!v) return;
    const { records: list, failed } = await v.loadAll();
    setRecords(new Map(list.map((r) => [r.id, r])));
    setFailedCount(failed);
  }, []);

  // Keep several open windows of the app in step.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('my-private-diary');
    channel.current = ch;
    let t: ReturnType<typeof setTimeout> | undefined;
    ch.onmessage = () => {
      clearTimeout(t);
      t = setTimeout(() => void reload(), 300);
    };
    return () => {
      clearTimeout(t);
      ch.close();
      channel.current = null;
    };
  }, [reload]);

  const lock = useCallback(async () => {
    for (const fn of [...flushers.current]) {
      try {
        await fn();
      } catch (e) {
        console.error('Could not save before locking', e);
      }
    }
    vaultRef.current = null;
    pendingVault.current = null;
    setVault(null);
    setRecords(new Map());
    setStatus(dbRef.current ? 'locked' : 'loading');
    window.dispatchEvent(new Event('diary:locked'));
  }, []);

  // Auto-lock after inactivity or when the app is hidden for too long.
  const autoLock = (records.get(SETTINGS_ID) as Settings | undefined)?.autoLockMinutes ?? 5;
  useEffect(() => {
    if (status !== 'unlocked') return;
    let last = Date.now();
    let hiddenAt = 0;
    const touch = () => {
      last = Date.now();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        if (autoLock === 0) void lock();
      } else if (hiddenAt && autoLock > 0 && Date.now() - hiddenAt > autoLock * 60_000) {
        void lock();
      }
    };
    const timer = setInterval(() => {
      if (autoLock > 0 && Date.now() - last > autoLock * 60_000) void lock();
    }, 10_000);
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      evs.forEach((e) => window.removeEventListener(e, touch));
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [status, autoLock, lock]);

  const save = useCallback(async <T extends AnyRecord>(rec: T): Promise<T> => {
    const v = requireVault();
    const next = { ...rec, updatedAt: Date.now() };
    setRecords((prev) => new Map(prev).set(next.id, next));
    await v.put(next);
    notifyOtherTabs();
    return next;
  }, []);

  const saveMany = useCallback(async (recs: AnyRecord[]) => {
    const v = requireVault();
    const now = Date.now();
    const next = recs.map((r) => ({ ...r, updatedAt: now }));
    setRecords((prev) => {
      const m = new Map(prev);
      for (const r of next) m.set(r.id, r);
      return m;
    });
    await v.putMany(next);
    notifyOtherTabs();
  }, []);

  const recordsRef = useRef(records);
  recordsRef.current = records;

  const api = useMemo<DiaryApi>(() => {
    const all = [...records.values()];
    const live = all.filter((r) => !r.deletedAt);
    const settings = (records.get(SETTINGS_ID) as Settings | undefined) ?? defaultSettings(0);
    const journals = live.filter((r): r is Journal => r.kind === 'journal').sort((a, b) => a.createdAt - b.createdAt);
    const entries = live
      .filter((r): r is Entry => r.kind === 'entry')
      .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || b.createdAt - a.createdAt);
    const expenses = live
      .filter((r): r is Expense => r.kind === 'expense')
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const notes = live
      .filter((r): r is Note => r.kind === 'note')
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    const recurring = live.filter((r): r is Recurring => r.kind === 'recurring');
    const wallets = live.filter((r): r is Wallet => r.kind === 'wallet').sort((a, b) => a.createdAt - b.createdAt);
    const transfers = live
      .filter((r): r is Transfer => r.kind === 'transfer')
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const goals = live.filter((r): r is Goal => r.kind === 'goal').sort((a, b) => a.createdAt - b.createdAt);
    const trash = all.filter((r) => r.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));

    return {
      status,
      error,
      vault,
      settings,
      journals,
      entries,
      expenses,
      notes,
      recurring,
      wallets,
      transfers,
      goals,
      trash,
      failedCount,
      get: (id) => recordsRef.current.get(id),

      async createVault(password) {
        const { vault: v, recoveryKey } = await Vault.create(db(), password);
        pendingVault.current = v;
        return recoveryKey;
      },
      async finishSetup(patch) {
        const v = pendingVault.current;
        if (!v) throw new Error('Setup was not started');
        pendingVault.current = null;
        await open(v, patch);
      },
      async unlock(password) {
        const v = await Vault.unlock(db(), password);
        await open(v);
        // The password was used: the PIN (if set) works again for its full period.
        await renewPin(db()).catch(() => {});
      },
      async recover(recoveryKey, newPassword) {
        const v = await Vault.recover(db(), recoveryKey, newPassword);
        await open(v);
        await renewPin(db()).catch(() => {});
      },
      async restoreBackup(file) {
        await Vault.restoreBackup(db(), file);
        setStatus('locked');
      },
      async mergeBackup(file, password) {
        const v = requireVault();
        const result = await v.mergeBackup(file, password);
        await open(v);
        notifyOtherTabs();
        return result;
      },
      async openVault(v) {
        pendingVault.current = null;
        await open(v);
      },
      reload,
      getDb: db,
      lock,
      save,
      saveMany,
      async updateSettings(patch) {
        const cur = (recordsRef.current.get(SETTINGS_ID) as Settings | undefined) ?? defaultSettings();
        const next = await save({ ...cur, ...patch });
        applyTheme(next.theme, next.accent);
      },
      async changeCurrency(code) {
        const cur = (recordsRef.current.get(SETTINGS_ID) as Settings | undefined) ?? defaultSettings();
        if (cur.currency === code) return;
        const shift = currencyDigits(code) - currencyDigits(cur.currency);
        const scale = (n: number) => (shift >= 0 ? n * 10 ** shift : Math.round(n / 10 ** -shift));
        const writes: AnyRecord[] = [];
        if (shift !== 0) {
          for (const r of recordsRef.current.values()) {
            if (r.kind === 'expense' || r.kind === 'recurring') writes.push({ ...r, amount: Math.max(1, scale(r.amount)) });
          }
        }
        const budgets = Object.fromEntries(Object.entries(cur.categoryBudgets).map(([k, v]) => [k, scale(v)]));
        writes.push({
          ...cur,
          currency: code,
          monthlyBudget: cur.monthlyBudget == null ? null : scale(cur.monthlyBudget),
          categoryBudgets: budgets,
        });
        await saveMany(writes);
      },
      async moveToTrash(id) {
        const r = recordsRef.current.get(id);
        if (!r || r.kind === 'settings') return;
        if (r.kind === 'journal' && r.id === DEFAULT_JOURNAL_ID) return;
        await save({ ...r, deletedAt: Date.now() });
      },
      async restoreFromTrash(id) {
        const r = recordsRef.current.get(id);
        if (r) await save({ ...r, deletedAt: null });
      },
      async deleteForever(ids) {
        const v = requireVault();
        const recs = ids.map((id) => recordsRef.current.get(id)).filter((r): r is AnyRecord => !!r);
        const photoIds = recs.flatMap(blobIdsOf);
        await v.destroy(ids);
        if (photoIds.length) await v.deleteBlobs(photoIds);
        setRecords((prev) => {
          const m = new Map(prev);
          for (const id of ids) m.delete(id);
          return m;
        });
        notifyOtherTabs();
      },
      async wipeEverything() {
        await Vault.wipe(db());
        vaultRef.current = null;
        setVault(null);
        setRecords(new Map());
        setStatus('welcome');
        notifyOtherTabs();
      },
      registerFlush(fn) {
        flushers.current.add(fn);
        return () => flushers.current.delete(fn);
      },
    };
  }, [status, error, vault, records, failedCount, open, lock, save, saveMany, reload]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export { WrongKeyError };
