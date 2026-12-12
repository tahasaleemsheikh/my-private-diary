/**
 * All encryption uses the browser's built-in Web Crypto API.
 *
 * Design:
 *  - A random 256-bit "data key" encrypts every record (AES-GCM).
 *  - The data key is stored only in wrapped (encrypted) form, twice:
 *      once under a key derived from the user's password (PBKDF2-SHA256),
 *      once under a key derived from the recovery key.
 *  - Changing the password re-wraps the data key; records are not re-encrypted.
 *  - Each record is bound to its id with AES-GCM additional data, so encrypted
 *    records cannot be swapped between ids.
 */

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Sealed {
  iv: Bytes;
  ct: Bytes;
}

export const PBKDF2_ITERATIONS = 600_000;
export const RECOVERY_ITERATIONS = 10_000;

const enc = new TextEncoder();
const dec = new TextDecoder();

export class WrongKeyError extends Error {
  constructor(message = 'Wrong password or key') {
    super(message);
    this.name = 'WrongKeyError';
  }
}

export function randomBytes(n: number): Bytes {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function utf8(s: string): Bytes {
  return enc.encode(s) as Bytes;
}

export function toB64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

export function fromB64(s: string): Bytes {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function deriveKey(secret: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', utf8(secret.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** The data key stays extractable so it can be wrapped for the sync account or a fingerprint. */
export function importDataKey(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

export async function exportDataKey(key: CryptoKey): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.exportKey('raw', key));
}

const EMPTY = new Uint8Array(0);

/**
 * Account key derivation (see shared/api.ts):
 *   master  = PBKDF2-SHA256(secret, salt, iterations)
 *   authKey = HKDF(master, "mpd-auth")  -> proves the password to the server
 *   wrapKey = HKDF(master, "mpd-wrap")  -> encrypts the data key; never leaves the device
 */
export async function deriveAccountKeys(
  secret: string,
  salt: Bytes,
  iterations: number,
): Promise<{ authKey: Bytes; wrapKey: CryptoKey }> {
  const base = await crypto.subtle.importKey('raw', utf8(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, 256),
  );
  const hk = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  master.fill(0);
  const authKey = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: EMPTY, info: utf8('mpd-auth') }, hk, 256),
  );
  const wrapKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: EMPTY, info: utf8('mpd-wrap') },
    hk,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { authKey, wrapKey };
}

/** An AES key from high-entropy material (e.g. a fingerprint/passkey PRF output). */
export async function keyFromMaterial(material: Bytes, info: string): Promise<CryptoKey> {
  const hk = await crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: EMPTY, info: utf8(info) },
    hk,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(key: CryptoKey, plain: Bytes, aad?: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const params: AesGcmParams = { name: 'AES-GCM', iv };
  if (aad !== undefined) params.additionalData = utf8(aad);
  const ct = new Uint8Array(await crypto.subtle.encrypt(params, key, plain));
  return { iv, ct };
}

export async function unseal(key: CryptoKey, sealed: Sealed, aad?: string): Promise<Bytes> {
  const params: AesGcmParams = { name: 'AES-GCM', iv: sealed.iv };
  if (aad !== undefined) params.additionalData = utf8(aad);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(params, key, sealed.ct));
  } catch {
    throw new WrongKeyError();
  }
}

export async function sealJson(key: CryptoKey, value: unknown, aad?: string): Promise<Sealed> {
  return seal(key, utf8(JSON.stringify(value)), aad);
}

export async function unsealJson<T>(key: CryptoKey, sealed: Sealed, aad?: string): Promise<T> {
  const bytes = await unseal(key, sealed, aad);
  return JSON.parse(dec.decode(bytes)) as T;
}

// ---------------------------------------------------------------------------
// Recovery key: 20 random bytes shown as 32 Crockford base32 chars in 8 groups.

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateRecoveryKey(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Normalise what the user typed: ignore case, spaces and dashes; fix look-alike letters. */
export function normalizeRecoveryKey(input: string): string {
  const clean = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return clean.match(/.{1,4}/g)?.join('-') ?? '';
}

export function isValidRecoveryKey(input: string): boolean {
  const n = normalizeRecoveryKey(input).replace(/-/g, '');
  return n.length === 32 && [...n].every((c) => B32.includes(c));
}

// ---------------------------------------------------------------------------

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string };

export function passwordStrength(pw: string): Strength {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (kinds >= 2) score++;
  if (kinds >= 3 && pw.length >= 10) score++;
  if (/^(.)\1+$/.test(pw) || /^(1234|password|qwerty)/i.test(pw)) score = 0;
  const s = Math.min(4, score) as Strength['score'];
  return { score: s, label: ['Too weak', 'Weak', 'Okay', 'Strong', 'Very strong'][s] };
}
