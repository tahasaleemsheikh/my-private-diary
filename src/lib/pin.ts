/**
 * 4-digit PIN quick unlock.
 *
 * A PIN has only 10,000 possibilities, so it is a convenience on top of the password, never a
 * replacement for it. How it is protected:
 *  - The data key is wrapped with a key derived from the PIN (PBKDF2, slow on purpose), and that
 *    result is sealed again with a random "device key" that the browser keeps non-extractable.
 *    The stored bytes alone (a copied backup, a synced server copy) can't be brute-forced: the
 *    PIN slot never leaves this device and is useless without this browser's device key.
 *  - 5 wrong PINs remove the PIN; the password is needed and the PIN must be set again.
 *  - The PIN stops working after a chosen number of days until the password (or fingerprint)
 *    is used once, which renews it.
 */
import { PBKDF2_ITERATIONS, WrongKeyError, deriveKey, fromB64, randomBytes, seal, toB64, unseal } from './crypto';
import { Vault, type DiaryDB } from './vault';

export const PIN_SLOT = 'pin';
export const PIN_DEVICE_KEY = 'pin-device';
export const PIN_LENGTH = 4;
export const MAX_PIN_TRIES = 5;
export const PIN_PERIODS = [1, 7, 30] as const;
export type PinPeriod = (typeof PIN_PERIODS)[number];
export const DEFAULT_PIN_PERIOD: PinPeriod = 7;

const DAY = 24 * 60 * 60 * 1000;
const OUTER_AAD = 'pin-device';

export interface PinSlot {
  v: 1;
  salt: string;
  iterations: number;
  /** Device-key-sealed bytes of the PIN-wrapped data key (iv || ct). */
  iv: string;
  ct: string;
  days: PinPeriod;
  createdAt: number;
  expiresAt: number;
  failures: number;
}

export type PinErrorCode = 'wrong' | 'locked' | 'expired' | 'missing';

export class PinError extends Error {
  constructor(
    message: string,
    readonly code: PinErrorCode,
    readonly triesLeft = 0,
  ) {
    super(message);
    this.name = 'PinError';
  }
}

export interface PinStatus {
  enabled: boolean;
  /** The password is needed once before the PIN works again. */
  expired: boolean;
  expiresAt: number | null;
  days: PinPeriod | null;
  triesLeft: number;
}

/** Four digits, and not an easy guess like 1234, 0000 or 1212. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'Use exactly 4 digits.';
  const d = [...pin].map(Number);
  if (d.every((x) => x === d[0])) return 'Avoid repeating one digit, like 1111.';
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  if (up || down) return 'Avoid counting digits, like 1234 or 4321.';
  if (pin.slice(0, 2) === pin.slice(2)) return 'Avoid repeating pairs, like 1212.';
  if (/^(19|20)\d\d$/.test(pin)) return 'Avoid years, like 1998 or 2024 — they are easy to guess.';
  return null;
}

async function getSlot(db: DiaryDB): Promise<PinSlot | null> {
  return Vault.getPlain<PinSlot>(db, PIN_SLOT);
}

async function deviceKey(db: DiaryDB, create: boolean): Promise<CryptoKey | null> {
  const existing = await Vault.getPlain<CryptoKey>(db, PIN_DEVICE_KEY);
  if (existing || !create) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await Vault.setPlain(db, PIN_DEVICE_KEY, key);
  return key;
}

export async function getPinStatus(db: DiaryDB, now = Date.now()): Promise<PinStatus> {
  const slot = await getSlot(db);
  if (!slot) return { enabled: false, expired: false, expiresAt: null, days: null, triesLeft: 0 };
  return {
    enabled: true,
    expired: now >= slot.expiresAt,
    expiresAt: slot.expiresAt,
    days: slot.days,
    triesLeft: Math.max(0, MAX_PIN_TRIES - slot.failures),
  };
}

/** Sets (or changes) the PIN for the open diary on this device. */
export async function enablePin(
  vault: Vault,
  pin: string,
  opts: { days?: PinPeriod; iterations?: number; now?: number } = {},
): Promise<void> {
  const problem = pinProblem(pin);
  if (problem) throw new PinError(problem, 'wrong');
  const db = vault.db;
  const now = opts.now ?? Date.now();
  const days = opts.days ?? DEFAULT_PIN_PERIOD;
  const iterations = opts.iterations ?? PBKDF2_ITERATIONS;
  const salt = randomBytes(16);
  const pinKey = await deriveKey(pin, salt, iterations);
  const wrapped = await vault.wrapDataKey(pinKey);
  const inner = new Uint8Array(wrapped.iv.length + wrapped.ct.length);
  inner.set(wrapped.iv, 0);
  inner.set(wrapped.ct, wrapped.iv.length);
  const dk = (await deviceKey(db, true))!;
  const outer = await seal(dk, inner, OUTER_AAD);
  const slot: PinSlot = {
    v: 1,
    salt: toB64(salt),
    iterations,
    iv: toB64(outer.iv),
    ct: toB64(outer.ct),
    days,
    createdAt: now,
    expiresAt: now + days * DAY,
    failures: 0,
  };
  await Vault.setPlain(db, PIN_SLOT, slot);
}

/** Changes how often the password is asked for. */
export async function setPinPeriod(db: DiaryDB, days: PinPeriod, now = Date.now()): Promise<void> {
  const slot = await getSlot(db);
  if (!slot) return;
  await Vault.setPlain(db, PIN_SLOT, { ...slot, days, expiresAt: now + days * DAY });
}

/** After the password or fingerprint opened the diary: the PIN works again for its period. */
export async function renewPin(db: DiaryDB, now = Date.now()): Promise<void> {
  const slot = await getSlot(db);
  if (!slot) return;
  await Vault.setPlain(db, PIN_SLOT, { ...slot, failures: 0, expiresAt: now + slot.days * DAY });
}

export async function disablePin(db: DiaryDB): Promise<void> {
  await Vault.deletePlain(db, PIN_SLOT);
  await Vault.deletePlain(db, PIN_DEVICE_KEY);
}

/** Opens the diary with the PIN. Throws PinError ('wrong' with triesLeft, 'locked', 'expired', 'missing'). */
export async function unlockWithPin(db: DiaryDB, pin: string, now = Date.now()): Promise<Vault> {
  const slot = await getSlot(db);
  const dk = await deviceKey(db, false);
  if (!slot || !dk) throw new PinError('PIN unlock is not set up on this device.', 'missing');
  if (now >= slot.expiresAt) {
    throw new PinError(`For your safety, enter your password once every ${periodLabel(slot.days)}.`, 'expired');
  }
  if (!/^\d{4}$/.test(pin)) throw new PinError('Enter your 4-digit PIN.', 'wrong', MAX_PIN_TRIES - slot.failures);

  let inner: Uint8Array;
  try {
    inner = await unseal(dk, { iv: fromB64(slot.iv), ct: fromB64(slot.ct) }, OUTER_AAD);
  } catch {
    // The device key and the slot don't belong together: nothing a PIN can fix.
    await disablePin(db);
    throw new PinError('PIN unlock needs to be set up again. Use your password.', 'missing');
  }
  const pinKey = await deriveKey(pin, fromB64(slot.salt), slot.iterations);
  try {
    const vault = await Vault.unlockWithWrapKey(db, pinKey, { iv: inner.slice(0, 12), ct: inner.slice(12) });
    if (slot.failures) await Vault.setPlain(db, PIN_SLOT, { ...slot, failures: 0 });
    return vault;
  } catch (e) {
    if (!(e instanceof WrongKeyError)) throw e;
    const failures = slot.failures + 1;
    if (failures >= MAX_PIN_TRIES) {
      await disablePin(db);
      throw new PinError('Too many wrong PINs. Use your password, then set a new PIN in Settings.', 'locked');
    }
    await Vault.setPlain(db, PIN_SLOT, { ...slot, failures });
    const left = MAX_PIN_TRIES - failures;
    throw new PinError(`Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`, 'wrong', left);
  }
}

export function periodLabel(days: number): string {
  return days === 1 ? 'day' : days === 7 ? 'week' : days === 30 ? '30 days' : `${days} days`;
}
