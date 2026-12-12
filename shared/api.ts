/**
 * The HTTP contract between the app and the sync server.
 * Imported by both sides, so it must contain only types and plain constants.
 *
 * Zero-knowledge design:
 *  - The password never leaves the device. The device derives
 *      master  = PBKDF2-SHA256(password, salt, iterations)
 *      authKey = HKDF(master, "mpd-auth")   -> sent to the server, which stores only scrypt(authKey)
 *      wrapKey = HKDF(master, "mpd-wrap")   -> stays on the device, encrypts the data key
 *  - The server stores the data key only wrapped (KeyBundle), and every record and photo only encrypted.
 *  - The recovery key works the same way (RecoveryBundle + its own authKey), so an account can be
 *    recovered without the server ever being able to read anything.
 */

export const API_PREFIX = '/api/v1';

/** A key slot: the data key wrapped by HKDF(PBKDF2(secret, salt, iterations), "mpd-wrap"). Base64 fields. */
export interface KeyBundle {
  salt: string;
  iterations: number;
  iv: string;
  ct: string;
}

export type Plan = 'free' | 'trial' | 'premium';

export interface UserInfo {
  id: string;
  email: string;
  createdAt: number;
  plan: Plan;
  trialEndsAt: number | null;
  premiumUntil: number | null;
  /** True while the trial or Premium is active. Pull always works; push and uploads need this. */
  syncEnabled: boolean;
  storageUsed: number;
  storageLimit: number;
}

// ---- auth -----------------------------------------------------------------

/** POST /auth/prelogin. Unknown emails get stable fake params (no account enumeration). */
export interface PreloginReq {
  email: string;
}
export interface PreloginRes {
  salt: string;
  iterations: number;
}

/** POST /auth/register -> SessionRes (201). 409 email_taken. */
export interface RegisterReq {
  email: string;
  /** base64, 32 bytes */
  authKey: string;
  keyBundle: KeyBundle;
  recovery: KeyBundle & { authKey: string };
  deviceName: string;
}

/** POST /auth/login -> SessionRes. 401 invalid_credentials. */
export interface LoginReq {
  email: string;
  authKey: string;
  deviceName: string;
}

export interface SessionRes {
  token: string;
  user: UserInfo;
  keyBundle: KeyBundle;
  recovery: KeyBundle;
}

/** GET /auth/me -> { user } */
export interface MeRes {
  user: UserInfo;
}

/** POST /auth/logout -> 204 (ends the current session) */

/** POST /auth/password -> 204. Requires the current authKey. */
export interface ChangePasswordReq {
  authKey: string;
  newAuthKey: string;
  keyBundle: KeyBundle;
  /** End every other session (other devices must sign in again). */
  signOutOthers?: boolean;
}

/** POST /auth/recovery -> 204. Replaces the recovery key. Requires the current authKey. */
export interface ChangeRecoveryReq {
  authKey: string;
  recovery: KeyBundle & { authKey: string };
}

/** POST /auth/recover/start -> RecoverStartRes. Unknown emails get a stable fake bundle. */
export interface RecoverStartReq {
  email: string;
}
export interface RecoverStartRes {
  recovery: KeyBundle;
}

/** POST /auth/recover/finish -> SessionRes. 401 invalid_credentials. Ends all other sessions. */
export interface RecoverFinishReq {
  email: string;
  recoveryAuthKey: string;
  newAuthKey: string;
  keyBundle: KeyBundle;
  deviceName: string;
}

/** POST /account/delete -> 204. Deletes the account and every stored item. */
export interface DeleteAccountReq {
  authKey: string;
}

// ---- sessions (devices) ---------------------------------------------------

/** GET /sessions -> { sessions } ; DELETE /sessions/:id -> 204 */
export interface SessionInfo {
  id: string;
  deviceName: string;
  createdAt: number;
  lastUsedAt: number;
  current: boolean;
}
export interface SessionsRes {
  sessions: SessionInfo[];
}

// ---- sync -----------------------------------------------------------------

/** An encrypted record exactly as stored on the device. iv/ct are base64; tombstones have neither. */
export interface SyncItem {
  id: string;
  updatedAt: number;
  tomb?: boolean;
  iv?: string;
  ct?: string;
}

export interface SyncItemOut extends SyncItem {
  /** Server sequence number; increases with every accepted change. */
  seq: number;
}

/** GET /sync/pull?since=<cursor>&limit=<n> -> PullRes. Works even without Premium. */
export interface PullRes {
  items: SyncItemOut[];
  cursor: number;
  more: boolean;
}

/**
 * POST /sync/push -> PushRes. 402 payment_required when sync is not enabled.
 * Last write wins by updatedAt: an item is accepted when it is newer than the server copy.
 * When the server copy is newer (or equal with different content), it comes back in `conflicts`.
 */
export interface PushReq {
  items: SyncItem[];
}
export interface PushRes {
  accepted: string[];
  conflicts: SyncItemOut[];
  cursor: number;
}

/**
 * Photos and audio:
 *  PUT  /blobs/:id   body: application/octet-stream = iv (12 bytes) || ciphertext ; header x-blob-mime
 *                    -> 204. 402 without Premium, 413 too large / over quota.
 *  GET  /blobs/:id   -> the same bytes, header x-blob-mime. 404 if missing.
 *  GET  /blobs       -> BlobListRes
 *  DELETE /blobs/:id -> 204
 */
export interface BlobListRes {
  ids: string[];
}

// ---- billing --------------------------------------------------------------

export interface PlanInfo {
  id: 'monthly' | 'yearly';
  name: string;
  /** Display price, e.g. "$2.99 / month" */
  price: string;
  days: number;
}

/** GET /billing/plans -> PlansRes */
export interface PlansRes {
  plans: PlanInfo[];
  /** Where to buy Premium (configured on the server), or null. */
  checkoutUrl: string | null;
  trialDays: number;
}

/** POST /billing/redeem -> MeRes. 404 not_found for unknown or used codes. */
export interface RedeemReq {
  code: string;
}

/** Admin (header Authorization: Bearer <ADMIN_TOKEN>):
 *  POST /admin/codes { days, count } -> { codes: string[] }
 *  GET  /admin/stats -> { users, premium, trial, items, blobsBytes }
 */
export interface AdminCodesReq {
  days: number;
  count: number;
}

// ---- push reminders --------------------------------------------------------

export interface Reminder {
  /** Local time HH:MM */
  time: string;
  /** IANA time zone, e.g. "Asia/Karachi" */
  timezone: string;
  /** Days of week, 0 = Sunday ... 6 = Saturday */
  days: number[];
}

/** GET /push/key -> { publicKey } (VAPID, base64url) or 404 when push is not configured. */
export interface PushKeyRes {
  publicKey: string;
}

/** POST /push/subscribe -> 204 ; POST /push/unsubscribe { endpoint } -> 204 */
export interface PushSubscribeReq {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  reminder: Reminder;
}

// ---- errors ---------------------------------------------------------------

export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'invalid_credentials'
  | 'email_taken'
  | 'forbidden'
  | 'not_found'
  | 'payment_required'
  | 'too_large'
  | 'rate_limited'
  | 'server_error';

export interface ApiErrorBody {
  error: string;
  code: ErrorCode;
}

export const LIMITS = {
  pushItems: 500,
  pullLimit: 500,
  /** Max size of one encrypted record (base64 ct). */
  itemBytes: 512 * 1024,
  /** Max size of one encrypted photo / audio clip. */
  blobBytes: 12 * 1024 * 1024,
  trialStorage: 1024 * 1024 * 1024,
  premiumStorage: 10 * 1024 * 1024 * 1024,
  trialDays: 14,
  kdfIterations: 600_000,
} as const;
