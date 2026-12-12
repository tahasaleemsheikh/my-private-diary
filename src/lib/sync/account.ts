/**
 * Sync account flows. Zero-knowledge: the password and recovery key never leave the device;
 * the server only receives authKeys (to check them) and the wrapped data key (see shared/api.ts).
 *
 * After signing up or in, this device's password and recovery slots are the SAME slots the
 * server stores, so the account password and the diary password are one and the same.
 */
import { LIMITS, type KeyBundle, type UserInfo } from '../../../shared/api';
import {
  type Bytes,
  RECOVERY_ITERATIONS,
  WrongKeyError,
  deriveAccountKeys,
  fromB64,
  generateRecoveryKey,
  normalizeRecoveryKey,
  toB64,
  unseal,
} from '../crypto';
import { disableBiometric } from '../biometric';
import { disablePin } from '../pin';
import { Vault, makeAccountSlot, slotFromJSON, slotToJSON, type DiaryDB, type KeySlot, type StoredRecord } from '../vault';
import { ApiError, SyncApi } from './api';
import { SyncEngine } from './engine';
import { clearSession, loadSession, saveSession, type SyncSession } from './session';

export { SESSION_SECRET, clearSession, loadSession, saveSession, type SyncSession } from './session';

export interface AccountConfig {
  /** Client for the server, without a token. */
  api?: SyncApi;
  /** PBKDF2 iterations for the account password (lower only in tests). */
  iterations?: number;
  recoveryIterations?: number;
  deviceName?: string;
}

interface Resolved {
  api: SyncApi;
  iterations: number;
  recoveryIterations: number;
  deviceName: string;
}

function resolve(cfg: AccountConfig = {}): Resolved {
  return {
    api: cfg.api ?? new SyncApi(),
    iterations: cfg.iterations ?? LIMITS.kdfIterations,
    recoveryIterations: cfg.recoveryIterations ?? RECOVERY_ITERATIONS,
    deviceName: cfg.deviceName ?? guessDeviceName(),
  };
}

/** e.g. "Chrome on Android" — shown in the account's device list. */
export function guessDeviceName(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'this device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/i.test(ua)
      ? 'Samsung Internet'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : '';
  return browser ? `${browser} on ${os}` : os === 'this device' ? 'Device' : os;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

// -- slots <-> server bundles --------------------------------------------------

export function bundleFromSlot(s: KeySlot): KeyBundle {
  const j = slotToJSON(s);
  return { salt: j.salt, iterations: j.iterations, iv: j.iv, ct: j.ct };
}

export function slotFromBundle(b: KeyBundle): KeySlot {
  return slotFromJSON({ salt: b.salt, iterations: b.iterations, iv: b.iv, ct: b.ct, kind: 'hkdf' });
}

const KEY_AAD = 'data-key';

/** Opens a server bundle with an already-derived wrap key. Throws WrongKeyError. */
async function openBundle(wrapKey: CryptoKey, b: KeyBundle): Promise<Bytes> {
  return unseal(wrapKey, { iv: fromB64(b.iv), ct: fromB64(b.ct) }, KEY_AAD);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/** Every record and photo will be sent on the next sync (first upload to a new account). */
async function markAllForUpload(vault: Vault): Promise<void> {
  const db = vault.db;
  const rows = await db.getAll('records');
  const blobs = await db.getAll('blobs');
  const tx = db.transaction(['records', 'blobs'], 'readwrite');
  for (const r of rows) await tx.objectStore('records').put({ ...r, dirty: true });
  for (const b of blobs) await tx.objectStore('blobs').put({ ...b, synced: false });
  await tx.done;
}

/**
 * When joining an account with an existing diary, the account's settings should win over this
 * device's (which were probably just created). Makes the local settings the oldest possible copy.
 */
async function preferAccountSettings(vault: Vault): Promise<void> {
  const row = (await vault.db.get('records', 'settings')) as StoredRecord | undefined;
  if (row && !row.tomb) await vault.db.put('records', { ...row, updatedAt: 1, dirty: false });
}

/** Proves the password: derives the authKey with the salt the server gives for this email. */
async function login(r: Resolved, email: string, password: string) {
  const pre = await r.api.prelogin(email);
  let keys = await deriveAccountKeys(password, fromB64(pre.salt), pre.iterations);
  const res = await r.api.login({ email, authKey: toB64(keys.authKey), deviceName: r.deviceName });
  if (res.keyBundle.salt !== pre.salt || res.keyBundle.iterations !== pre.iterations) {
    keys = await deriveAccountKeys(password, fromB64(res.keyBundle.salt), res.keyBundle.iterations);
  }
  const raw = await openBundle(keys.wrapKey, res.keyBundle);
  return { res, raw };
}

async function currentAuthKey(r: Resolved, email: string, password: string): Promise<string> {
  const pre = await r.api.prelogin(email);
  const { authKey } = await deriveAccountKeys(password, fromB64(pre.salt), pre.iterations);
  return toB64(authKey);
}

function sessionFrom(email: string, res: { token: string; user: UserInfo }): SyncSession {
  return { email, token: res.token, userId: res.user.id, cursor: 0, lastSyncAt: null, user: res.user };
}

// -- flows ---------------------------------------------------------------------

/**
 * Creates a sync account for this diary. The diary password becomes the account password.
 * A NEW recovery key is made (it works on every device); show it to the user.
 */
export async function signUp(
  vault: Vault,
  email: string,
  diaryPassword: string,
  cfg?: AccountConfig,
): Promise<{ recoveryKey: string; user: UserInfo }> {
  const r = resolve(cfg);
  const mail = normalizeEmail(email);
  if (!(await vault.verifyPassword(diaryPassword))) throw new WrongKeyError();
  const raw = await vault.exportRawKey();
  try {
    const recoveryKey = generateRecoveryKey();
    const pw = await makeAccountSlot(diaryPassword, raw, r.iterations);
    const rk = await makeAccountSlot(normalizeRecoveryKey(recoveryKey), raw, r.recoveryIterations);
    const res = await r.api.register({
      email: mail,
      authKey: toB64(pw.authKey),
      keyBundle: bundleFromSlot(pw.slot),
      recovery: { ...bundleFromSlot(rk.slot), authKey: toB64(rk.authKey) },
      deviceName: r.deviceName,
    });
    await vault.setSlots(pw.slot, rk.slot);
    await markAllForUpload(vault);
    await saveSession(vault, sessionFrom(mail, res));
    return { recoveryKey, user: res.user };
  } finally {
    raw.fill(0);
  }
}

export class SignInCancelled extends Error {
  constructor() {
    super('Sign-in cancelled');
    this.name = 'SignInCancelled';
  }
}

/**
 * Signs this (unlocked) diary in to an existing account.
 * If the account's data key differs from this device's, `confirmCombine` is asked first;
 * on yes, everything here is re-encrypted with the account key and uploaded.
 * Afterwards the diary password on this device is the account password.
 */
export async function signInExisting(
  vault: Vault,
  email: string,
  password: string,
  confirmCombine: () => Promise<boolean>,
  cfg?: AccountConfig,
): Promise<{ user: UserInfo; combined: boolean }> {
  const r = resolve(cfg);
  const mail = normalizeEmail(email);
  const { res, raw } = await login(r, mail, password);
  try {
    const mine = await vault.exportRawKey();
    const same = sameBytes(mine, raw);
    mine.fill(0);
    const pwSlot = slotFromBundle(res.keyBundle);
    const rkSlot = slotFromBundle(res.recovery);
    if (same) {
      await vault.setSlots(pwSlot, rkSlot);
    } else {
      if (!(await confirmCombine())) {
        await r.api.withToken(res.token).logout().catch(() => {});
        throw new SignInCancelled();
      }
      await vault.adoptKey(raw, pwSlot, rkSlot);
      // The fingerprint passkey and the PIN held the old key, so they can't open the diary any more.
      await disableBiometric(vault.db);
      await disablePin(vault.db);
      await preferAccountSettings(vault);
    }
    await saveSession(vault, sessionFrom(mail, res));
    return { user: res.user, combined: !same };
  } finally {
    raw.fill(0);
  }
}

/**
 * First start on a new device: creates this device's diary from the account and downloads
 * everything before it is opened (so default settings never overwrite the account's).
 */
export async function signInNewDevice(db: DiaryDB, email: string, password: string, cfg?: AccountConfig): Promise<Vault> {
  const r = resolve(cfg);
  const mail = normalizeEmail(email);
  const { res, raw } = await login(r, mail, password);
  let vault: Vault;
  try {
    vault = await Vault.createFromKey(db, raw, slotFromBundle(res.keyBundle), slotFromBundle(res.recovery), {
      iterations: r.iterations,
      recoveryIterations: r.recoveryIterations,
    });
  } finally {
    raw.fill(0);
  }
  await saveSession(vault, sessionFrom(mail, res));
  try {
    await new SyncEngine(vault, r.api).sync({ blobs: false });
  } catch (e) {
    // The diary exists now; the next sync will finish the download.
    console.warn('First download did not finish', e);
  }
  return vault;
}

/** Signs this device out. The diary stays on the device. */
export async function signOut(vault: Vault, cfg?: AccountConfig): Promise<void> {
  const r = resolve(cfg);
  const s = await loadSession(vault);
  if (s) await r.api.withToken(s.token).logout().catch(() => {});
  await clearSession(vault);
}

/** Deletes the account and everything on the server. The diary stays on this device. */
export async function deleteAccount(vault: Vault, password: string, cfg?: AccountConfig): Promise<void> {
  const r = resolve(cfg);
  const s = await loadSession(vault);
  if (!s) throw new ApiError('Not signed in', 'unauthorized', 401);
  if (!(await vault.verifyPassword(password))) throw new WrongKeyError();
  const authKey = await currentAuthKey(r, s.email, password);
  await r.api.withToken(s.token).deleteAccount({ authKey });
  await clearSession(vault);
}

/**
 * Changes the password on this device and, when signed in, on the account
 * (server first, so the two never disagree). Throws WrongKeyError for a wrong current password.
 */
export async function changePasswordEverywhere(
  vault: Vault,
  current: string,
  next: string,
  cfg?: AccountConfig & { signOutOthers?: boolean },
): Promise<void> {
  const r = resolve(cfg);
  if (!(await vault.verifyPassword(current))) throw new WrongKeyError();
  const s = await loadSession(vault);
  if (!s) {
    await vault.changePassword(current, next);
    return;
  }
  const raw = await vault.exportRawKey();
  try {
    const authKey = await currentAuthKey(r, s.email, current);
    const pw = await makeAccountSlot(next, raw, r.iterations);
    await r.api.withToken(s.token).changePassword({
      authKey,
      newAuthKey: toB64(pw.authKey),
      keyBundle: bundleFromSlot(pw.slot),
      signOutOthers: cfg?.signOutOthers ?? false,
    });
    const meta = await vault.getMeta();
    await vault.setSlots(pw.slot, meta.recovery);
  } finally {
    raw.fill(0);
  }
}

/** Makes a new recovery key on this device and, when signed in, on the account. */
export async function resetRecoveryEverywhere(vault: Vault, password: string, cfg?: AccountConfig): Promise<string> {
  const r = resolve(cfg);
  if (!(await vault.verifyPassword(password))) throw new WrongKeyError();
  const s = await loadSession(vault);
  if (!s) return vault.resetRecoveryKey(password);
  const raw = await vault.exportRawKey();
  try {
    const recoveryKey = generateRecoveryKey();
    const rk = await makeAccountSlot(normalizeRecoveryKey(recoveryKey), raw, r.recoveryIterations);
    const authKey = await currentAuthKey(r, s.email, password);
    await r.api.withToken(s.token).changeRecovery({
      authKey,
      recovery: { ...bundleFromSlot(rk.slot), authKey: toB64(rk.authKey) },
    });
    const meta = await vault.getMeta();
    await vault.setSlots(meta.password, rk.slot);
    return recoveryKey;
  } finally {
    raw.fill(0);
  }
}

/**
 * "Forgot password": opens the diary with the recovery key and sets a new password here.
 * When this device is signed in, the account password is reset too (the server checks the
 * recovery key's authKey). Returns whether the account was updated.
 */
export async function recoverEverywhere(
  db: DiaryDB,
  recoveryKey: string,
  newPassword: string,
  cfg?: AccountConfig,
): Promise<{ vault: Vault; accountUpdated: boolean; accountError: unknown }> {
  const r = resolve(cfg);
  const vault = await Vault.recover(db, recoveryKey, newPassword, {
    iterations: r.iterations,
    recoveryIterations: r.recoveryIterations,
  });
  const s = await loadSession(vault);
  if (!s) return { vault, accountUpdated: false, accountError: null };
  try {
    const start = await r.api.recoverStart(s.email);
    const { authKey: recoveryAuth } = await deriveAccountKeys(
      normalizeRecoveryKey(recoveryKey),
      fromB64(start.recovery.salt),
      start.recovery.iterations,
    );
    const raw = await vault.exportRawKey();
    let pw;
    try {
      pw = await makeAccountSlot(newPassword, raw, r.iterations);
    } finally {
      raw.fill(0);
    }
    const res = await r.api.recoverFinish({
      email: s.email,
      recoveryAuthKey: toB64(recoveryAuth),
      newAuthKey: toB64(pw.authKey),
      keyBundle: bundleFromSlot(pw.slot),
      deviceName: r.deviceName,
    });
    const meta = await vault.getMeta();
    await vault.setSlots(pw.slot, meta.recovery);
    await saveSession(vault, { ...s, token: res.token, user: res.user });
    return { vault, accountUpdated: true, accountError: null };
  } catch (e) {
    // The diary is open with the new password; the account keeps its old one for now.
    return { vault, accountUpdated: false, accountError: e };
  }
}
