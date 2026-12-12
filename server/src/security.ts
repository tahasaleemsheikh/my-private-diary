import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** scrypt with explicit parameters (N must be a power of two). */
function scryptAsync(secret: Buffer, salt: Buffer, N: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, 32, { N, r: 8, p: 1, maxmem: 256 * N * 8 + 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** Hash of a client-derived auth key. The auth key is already high-entropy; scrypt adds defence in depth. */
export async function hashSecret(secret: Buffer, N: number): Promise<{ salt: Buffer; hash: Buffer }> {
  const salt = randomBytes(16);
  return { salt, hash: await scryptAsync(secret, salt, N) };
}

export async function verifySecret(secret: Buffer, salt: Uint8Array, hash: Uint8Array, N: number): Promise<boolean> {
  const got = await scryptAsync(secret, Buffer.from(salt), N);
  const want = Buffer.from(hash);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function sha256(data: string | Uint8Array): Buffer {
  return createHash('sha256').update(data).digest();
}

/** Constant-time comparison of two strings of any length. */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/** Deterministic pseudo-random bytes for fake responses (no account enumeration). */
export function fakeBytes(secret: string, label: string, length: number): Buffer {
  const out: Buffer[] = [];
  let total = 0;
  for (let i = 0; total < length; i++) {
    const block = createHmac('sha256', secret).update(`${label}:${i}`).digest();
    out.push(block);
    total += block.length;
  }
  return Buffer.concat(out).subarray(0, length);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function newId(bytes = 12): string {
  return randomBytes(bytes).toString('base64url');
}

/** Decodes standard or url-safe base64; returns null if it is not valid base64. */
export function decodeB64(s: string): Buffer | null {
  if (typeof s !== 'string' || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(s) || s.length % 4 === 1) return null;
  return Buffer.from(s, s.includes('-') || s.includes('_') ? 'base64url' : 'base64');
}

// Redeem codes: 12 characters in groups of four, without look-alike characters.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export function newRedeemCode(): string {
  const bytes = randomBytes(12);
  let s = '';
  for (const b of bytes) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return s.match(/.{4}/g)!.join('-');
}

export function normalizeRedeemCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean.match(/.{1,4}/g)?.join('-') ?? '';
}
