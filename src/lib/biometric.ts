import { type Bytes, WrongKeyError, fromB64, keyFromMaterial, randomBytes, toB64 } from './crypto';
import { APP_NAME } from './defaults';
import { Vault, type DiaryDB } from './vault';

/**
 * Fingerprint / face unlock with a passkey (WebAuthn) and its PRF extension.
 *
 * The passkey turns a fixed random salt into a secret that only this device's fingerprint
 * sensor can produce. That secret wraps the diary's data key, so:
 *  - nothing secret is stored in plain form (the slot is useless without the fingerprint);
 *  - the password keeps working, and changing it does not break fingerprint unlock;
 *  - if the data key ever changes (e.g. joining another sync account), the slot must be set up again.
 */

export const BIO_SLOT = 'bio';
const PRF_INFO = 'mpd-bio';

export const NOT_SUPPORTED_MSG = "This device can't use fingerprint unlock.";

export interface BioSlot {
  credentialId: string;
  salt: string;
  iv: string;
  ct: string;
  createdAt: number;
}

export class BiometricError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BiometricError';
  }
}

interface PrfResults {
  prf?: { enabled?: boolean; results?: { first?: BufferSource } };
}

/** Copies any BufferSource into a fresh Uint8Array. */
function toBytes(src: BufferSource): Bytes {
  const view = ArrayBuffer.isView(src) ? new Uint8Array(src.buffer, src.byteOffset, src.byteLength) : new Uint8Array(src);
  const out = new Uint8Array(view.length);
  out.set(view);
  return out;
}

function prfExtension(salt: Bytes): AuthenticationExtensionsClientInputs {
  return { prf: { eval: { first: salt } } } as unknown as AuthenticationExtensionsClientInputs;
}

/** True when this browser has a fingerprint/face passkey that can produce PRF secrets. */
export async function isBiometricSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof PublicKeyCredential === 'undefined' || !navigator.credentials) return false;
  const PKC = PublicKeyCredential as unknown as {
    getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
    isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
  };
  try {
    if (typeof PKC.getClientCapabilities === 'function') {
      const caps = await PKC.getClientCapabilities();
      if (caps && caps['extension:prf'] === false) return false;
    }
    return typeof PKC.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
      ? await PKC.isUserVerifyingPlatformAuthenticatorAvailable()
      : false;
  } catch {
    return false;
  }
}

/** A friendly message for any error from setting up or using fingerprint unlock. */
export function bioErrorMessage(e: unknown): string {
  if (e instanceof BiometricError) return e.message;
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return 'The fingerprint check was cancelled or timed out.';
  if (name === 'InvalidStateError') return 'This fingerprint is already set up. Try again.';
  if (name === 'NotSupportedError' || name === 'SecurityError') return NOT_SUPPORTED_MSG;
  return 'Fingerprint unlock did not work. Use your password.';
}

/** Asks the device for the fingerprint and returns the PRF secret for this credential. */
async function evaluatePrf(credentialId: Bytes, salt: Bytes): Promise<Bytes | null> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [{ type: 'public-key', id: credentialId }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: prfExtension(salt),
    },
  })) as PublicKeyCredential | null;
  if (!assertion) throw new BiometricError('The fingerprint check was cancelled.');
  const first = (assertion.getClientExtensionResults() as PrfResults).prf?.results?.first;
  return first ? toBytes(first) : null;
}

export function getBioSlot(db: DiaryDB): Promise<BioSlot | null> {
  return Vault.getPlain<BioSlot>(db, BIO_SLOT);
}

/** Sets up fingerprint unlock for the open diary on this device. Stores nothing on failure. */
export async function enableBiometric(vault: Vault, db: DiaryDB, opts: { userName?: string } = {}): Promise<void> {
  const salt = randomBytes(32);
  const name = opts.userName?.trim() || 'My diary';
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: APP_NAME },
      user: { id: randomBytes(16), name, displayName: name },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
      attestation: 'none',
      extensions: prfExtension(salt),
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new BiometricError('Fingerprint setup was cancelled.');

  const ext = cred.getClientExtensionResults() as PrfResults;
  if (ext.prf?.enabled === false) throw new BiometricError(NOT_SUPPORTED_MSG);
  const credentialId = toBytes(cred.rawId);
  // Some devices return the secret while creating the passkey; others only when it is used.
  let secret = ext.prf?.results?.first ? toBytes(ext.prf.results.first) : await evaluatePrf(credentialId, salt);
  if (!secret || secret.length < 16) throw new BiometricError(NOT_SUPPORTED_MSG);

  const kek = await keyFromMaterial(secret, PRF_INFO);
  secret.fill(0);
  secret = null;
  const wrapped = await vault.wrapDataKey(kek);
  const slot: BioSlot = {
    credentialId: toB64(credentialId),
    salt: toB64(salt),
    iv: toB64(wrapped.iv),
    ct: toB64(wrapped.ct),
    createdAt: Date.now(),
  };
  await Vault.setPlain(db, BIO_SLOT, slot);
}

/** Unlocks the diary with the fingerprint. Throws BiometricError (or a WebAuthn DOMException). */
export async function unlockWithBiometric(db: DiaryDB): Promise<Vault> {
  const slot = await getBioSlot(db);
  if (!slot) throw new BiometricError('Fingerprint unlock is not set up on this device.');
  const secret = await evaluatePrf(fromB64(slot.credentialId), fromB64(slot.salt));
  if (!secret) throw new BiometricError(NOT_SUPPORTED_MSG);
  const kek = await keyFromMaterial(secret, PRF_INFO);
  secret.fill(0);
  try {
    return await Vault.unlockWithWrapKey(db, kek, { iv: fromB64(slot.iv), ct: fromB64(slot.ct) });
  } catch (e) {
    if (e instanceof WrongKeyError) {
      throw new BiometricError('Fingerprint unlock needs to be set up again. Unlock with your password, then turn it on in Settings.');
    }
    throw e;
  }
}

export async function disableBiometric(db: DiaryDB): Promise<void> {
  await Vault.deletePlain(db, BIO_SLOT);
}
