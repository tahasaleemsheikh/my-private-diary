import { describe, expect, it } from 'vitest';
import {
  WrongKeyError,
  deriveKey,
  fromB64,
  generateRecoveryKey,
  importDataKey,
  isValidRecoveryKey,
  normalizeRecoveryKey,
  passwordStrength,
  randomBytes,
  seal,
  sealJson,
  toB64,
  unseal,
  unsealJson,
  utf8,
} from '../../src/lib/crypto';

const newKey = () => importDataKey(randomBytes(32));
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('seal / unseal', () => {
  it('round-trips bytes', async () => {
    const key = await newKey();
    const sealed = await seal(key, utf8('hello diary'));
    expect(sealed.iv).toHaveLength(12);
    expect(text(await unseal(key, sealed))).toBe('hello diary');
  });

  it('uses a fresh IV each time, so the same text encrypts differently', async () => {
    const key = await newKey();
    const a = await seal(key, utf8('same'));
    const b = await seal(key, utf8('same'));
    expect(toB64(a.iv)).not.toBe(toB64(b.iv));
    expect(toB64(a.ct)).not.toBe(toB64(b.ct));
  });

  it('round-trips JSON', async () => {
    const key = await newKey();
    const value = { a: 1, b: ['x', 'y'], c: { d: null, e: 'ünïcødé 😀' } };
    expect(await unsealJson(key, await sealJson(key, value, 'id1'), 'id1')).toEqual(value);
  });

  it('throws WrongKeyError with the wrong key', async () => {
    const sealed = await seal(await newKey(), utf8('secret'));
    await expect(unseal(await newKey(), sealed)).rejects.toBeInstanceOf(WrongKeyError);
  });

  it('fails when the additional data (record id) does not match', async () => {
    const key = await newKey();
    const sealed = await seal(key, utf8('secret'), 'record-a');
    await expect(unseal(key, sealed, 'record-b')).rejects.toBeInstanceOf(WrongKeyError);
    await expect(unseal(key, sealed)).rejects.toBeInstanceOf(WrongKeyError);
    expect(text(await unseal(key, sealed, 'record-a'))).toBe('secret');
  });

  it('fails when the ciphertext is tampered with', async () => {
    const key = await newKey();
    const sealed = await seal(key, utf8('secret'));
    sealed.ct[0] ^= 1;
    await expect(unseal(key, sealed)).rejects.toBeInstanceOf(WrongKeyError);
  });
});

describe('deriveKey', () => {
  it('derives the same key from the same password and salt', async () => {
    const salt = randomBytes(16);
    const k1 = await deriveKey('my password', salt, 1000);
    const k2 = await deriveKey('my password', salt, 1000);
    expect(text(await unseal(k2, await seal(k1, utf8('ok'))))).toBe('ok');
  });

  it('derives a different key from a different salt or password', async () => {
    const salt = randomBytes(16);
    const k1 = await deriveKey('my password', salt, 1000);
    const sealed = await seal(k1, utf8('ok'));
    await expect(unseal(await deriveKey('my password', randomBytes(16), 1000), sealed)).rejects.toBeInstanceOf(WrongKeyError);
    await expect(unseal(await deriveKey('My password', salt, 1000), sealed)).rejects.toBeInstanceOf(WrongKeyError);
  });

  it('treats composed and decomposed accents as the same password', async () => {
    const salt = randomBytes(16);
    const composed = 'café';
    const decomposed = 'café';
    const sealed = await seal(await deriveKey(composed, salt, 1000), utf8('ok'));
    expect(text(await unseal(await deriveKey(decomposed, salt, 1000), sealed))).toBe('ok');
  });
});

describe('base64', () => {
  it('round-trips small and large arrays', () => {
    for (const n of [0, 1, 2, 3, 100, 200_000]) {
      const bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) & 255;
      expect(Array.from(fromB64(toB64(bytes)))).toEqual(Array.from(bytes));
    }
  });
});

describe('recovery key', () => {
  it('has 8 groups of 4 Crockford base32 characters', () => {
    for (let i = 0; i < 20; i++) {
      const k = generateRecoveryKey();
      expect(k).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/);
      expect(isValidRecoveryKey(k)).toBe(true);
    }
  });

  it('is different every time', () => {
    const keys = new Set(Array.from({ length: 50 }, generateRecoveryKey));
    expect(keys.size).toBe(50);
  });

  it('normalises case, spaces, dashes and look-alike letters', () => {
    const k = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
    expect(normalizeRecoveryKey(k.toLowerCase().replace(/-/g, ' '))).toBe(k);
    expect(normalizeRecoveryKey('O123 4567 89AB CDEF GHJK MNPQ RSTV WXYZ')).toBe(k);
    expect(normalizeRecoveryKey('0I23-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ')).toBe('0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ');
    expect(normalizeRecoveryKey('0L23-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ')).toBe('0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ');
  });

  it('rejects keys that are too short, too long or use invalid letters', () => {
    expect(isValidRecoveryKey('')).toBe(false);
    expect(isValidRecoveryKey('ABCD-EFGH')).toBe(false);
    expect(isValidRecoveryKey(generateRecoveryKey() + 'A')).toBe(false);
    expect(isValidRecoveryKey('UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU')).toBe(false);
  });
});

describe('passwordStrength', () => {
  it('scores passwords', () => {
    expect(passwordStrength('')).toEqual({ score: 0, label: '' });
    expect(passwordStrength('abc').score).toBe(0);
    expect(passwordStrength('aaaaaaaaaaaa').score).toBe(0);
    expect(passwordStrength('password123').score).toBe(0);
    expect(passwordStrength('sunflower').score).toBe(1);
    expect(passwordStrength('sunflower7').score).toBe(2);
    expect(passwordStrength('Sunflower7').score).toBe(3);
    expect(passwordStrength('Correct-Horse-Battery-9')).toEqual({ score: 4, label: 'Very strong' });
  });

  it('never goes above 4', () => {
    expect(passwordStrength('A very Long passphrase with 123 & symbols!').score).toBeLessThanOrEqual(4);
  });
});
