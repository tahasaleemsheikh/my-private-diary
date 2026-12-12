import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { getConnInfo } from '@hono/node-server/conninfo';
import { z } from 'zod';
import {
  API_PREFIX,
  LIMITS,
  type BlobListRes,
  type ErrorCode,
  type KeyBundle,
  type MeRes,
  type Plan,
  type PlansRes,
  type PreloginRes,
  type PullRes,
  type PushRes,
  type RecoverStartRes,
  type SessionRes,
  type SessionsRes,
  type SyncItemOut,
  type UserInfo,
} from '../../shared/api.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import {
  ApiError,
  badRequest,
  invalidCredentials,
  notFound,
  paymentRequired,
  rateLimited,
  tooLarge,
  unauthorized,
  type Status,
} from './errors.ts';
import { RateLimiter } from './ratelimit.ts';
import {
  decodeB64,
  fakeBytes,
  hashSecret,
  newId,
  newRedeemCode,
  newToken,
  normalizeRedeemCode,
  safeEqual,
  sha256,
  verifySecret,
} from './security.ts';

export interface AppDeps {
  db: Db;
  config: Config;
  /** Clock (injectable for tests). */
  now?: () => number;
}

export interface UserRow {
  id: string;
  email: string;
  auth_salt: Uint8Array;
  auth_hash: Uint8Array;
  kdf_salt: string;
  kdf_iterations: number;
  key_iv: string;
  key_ct: string;
  rec_salt: string;
  rec_iterations: number;
  rec_iv: string;
  rec_ct: string;
  rec_auth_salt: Uint8Array;
  rec_auth_hash: Uint8Array;
  created_at: number;
  trial_ends_at: number | null;
  premium_until: number | null;
  storage_used: number;
}

interface ItemRow {
  id: string;
  updated_at: number;
  tomb: boolean;
  iv: string | null;
  ct: string | null;
  size: number;
  seq: number;
}

type Env = { Variables: { user: UserRow; sessionId: string } };

const DAY = 86_400_000;

// ---------------------------------------------------------------------------
// Validation

const b64 = (minBytes: number, maxBytes: number) =>
  z
    .string()
    .max(Math.ceil(maxBytes / 3) * 4 + 4)
    .refine((s) => {
      const b = decodeB64(s);
      return !!b && b.length >= minBytes && b.length <= maxBytes;
    }, 'Invalid base64 value');

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please enter a valid email address');

const authKeySchema = b64(32, 32);

const keyBundleSchema = z.object({
  salt: b64(8, 64),
  iterations: z.number().int().min(1000).max(10_000_000),
  iv: b64(12, 12),
  ct: b64(16, 1024),
});

const recoverySchema = keyBundleSchema.extend({ authKey: authKeySchema });

const deviceNameSchema = z
  .string()
  .trim()
  .max(80)
  .transform((s) => s || 'Device');

const syncItemSchema = z
  .object({
    id: z.string().min(1).max(200),
    updatedAt: z.number().int().min(0).max(1e15),
    tomb: z.boolean().optional(),
    iv: z.string().max(64).optional(),
    ct: z.string().max(LIMITS.itemBytes, 'Item is too large').optional(),
  })
  .refine(
    (it) => it.tomb || (!!it.iv && decodeB64(it.iv)?.length === 12 && !!it.ct && (decodeB64(it.ct)?.length ?? 0) >= 16),
    'Items need iv and ct unless they are tombstones',
  );

const BLOB_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const MIME = /^[a-z]+\/[a-z0-9.+-]{1,80}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function validTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

async function readJson<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest('Invalid JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw badRequest(issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request');
  }
  return r.data;
}

// ---------------------------------------------------------------------------

export function planOf(u: Pick<UserRow, 'premium_until' | 'trial_ends_at'>, t: number) {
  const premium = u.premium_until != null && u.premium_until > t;
  const trial = !premium && u.trial_ends_at != null && u.trial_ends_at > t;
  const plan: Plan = premium ? 'premium' : trial ? 'trial' : 'free';
  return {
    plan,
    syncEnabled: plan !== 'free',
    storageLimit: premium ? LIMITS.premiumStorage : trial ? LIMITS.trialStorage : 0,
  };
}

function errorStatus(status: number): { status: Status; code: ErrorCode } {
  switch (status) {
    case 400:
      return { status: 400, code: 'bad_request' };
    case 401:
      return { status: 401, code: 'unauthorized' };
    case 403:
      return { status: 403, code: 'forbidden' };
    case 404:
      return { status: 404, code: 'not_found' };
    case 413:
      return { status: 413, code: 'too_large' };
    case 429:
      return { status: 429, code: 'rate_limited' };
    default:
      return { status: 500, code: 'server_error' };
  }
}

export function createApp({ db, config, now = Date.now }: AppDeps) {
  const limiter = new RateLimiter(now);
  const N = config.scryptN;

  // -- helpers ----------------------------------------------------------------

  const userInfo = (u: UserRow): UserInfo => {
    const p = planOf(u, now());
    return {
      id: u.id,
      email: u.email,
      createdAt: u.created_at,
      plan: p.plan,
      trialEndsAt: u.trial_ends_at,
      premiumUntil: u.premium_until,
      syncEnabled: p.syncEnabled,
      storageUsed: u.storage_used,
      storageLimit: p.storageLimit,
    };
  };

  const keyBundleOf = (u: UserRow): KeyBundle => ({ salt: u.kdf_salt, iterations: u.kdf_iterations, iv: u.key_iv, ct: u.key_ct });
  const recoveryOf = (u: UserRow): KeyBundle => ({ salt: u.rec_salt, iterations: u.rec_iterations, iv: u.rec_iv, ct: u.rec_ct });

  const sessionRes = (u: UserRow, token: string): SessionRes => ({
    token,
    user: userInfo(u),
    keyBundle: keyBundleOf(u),
    recovery: recoveryOf(u),
  });

  const findUser = async (email: string): Promise<UserRow | null> =>
    (await db.query<UserRow>('SELECT * FROM users WHERE email = $1', [email]))[0] ?? null;

  const getUser = async (q: Db, id: string): Promise<UserRow> => {
    const u = (await q.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]))[0];
    if (!u) throw unauthorized();
    return u;
  };

  const createSession = async (q: Db, userId: string, deviceName: string): Promise<string> => {
    const token = newToken();
    const t = now();
    await q.query(
      'INSERT INTO sessions (id, user_id, token_hash, device_name, created_at, last_used_at) VALUES ($1, $2, $3, $4, $5, $5)',
      [newId(), userId, sha256(token), deviceName, t],
    );
    return token;
  };

  const clientIp = (c: Context): string => {
    if (config.trustProxy) {
      const xf = c.req.header('x-forwarded-for');
      if (xf) return xf.split(',')[0].trim();
    }
    try {
      return getConnInfo(c).remote.address ?? 'unknown';
    } catch {
      return 'unknown';
    }
  };

  const limitAuth = (c: Context, email?: string) => {
    const r = config.rateLimits;
    if (!limiter.hit('ip:' + clientIp(c), r.authPerIp, 60_000)) throw rateLimited();
    if (email && !limiter.hit('email:' + email, r.authPerEmail, 60_000)) throw rateLimited();
  };

  const checkAuthKey = async (u: UserRow, authKeyB64: string): Promise<boolean> =>
    verifySecret(decodeB64(authKeyB64)!, u.auth_salt, u.auth_hash, N);

  /** Spends about the same time as a real check, so unknown emails can't be told apart by timing. */
  const dummyCheck = async () => {
    await hashSecret(Buffer.alloc(32), N);
  };

  const lockUser = (q: Db, userId: string) => q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [userId]);

  const toItemOut = (r: ItemRow): SyncItemOut =>
    r.tomb
      ? { id: r.id, updatedAt: r.updated_at, tomb: true, seq: r.seq }
      : { id: r.id, updatedAt: r.updated_at, iv: r.iv!, ct: r.ct!, seq: r.seq };

  // -- middleware -------------------------------------------------------------

  const requireAuth: MiddlewareHandler<Env> = async (c, next) => {
    const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(c.req.header('authorization') ?? '');
    if (!m) throw unauthorized();
    const rows = await db.query<UserRow & { session_id: string; last_used_at: number }>(
      `SELECT s.id AS session_id, s.last_used_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1`,
      [sha256(m[1])],
    );
    const row = rows[0];
    if (!row) throw unauthorized();
    if (!limiter.hit('session:' + row.session_id, config.rateLimits.perSession, 60_000)) throw rateLimited();
    const t = now();
    if (t - row.last_used_at > 60_000) {
      await db.query('UPDATE sessions SET last_used_at = $1 WHERE id = $2', [t, row.session_id]);
    }
    const { session_id, last_used_at: _ignored, ...user } = row;
    c.set('user', user);
    c.set('sessionId', session_id);
    await next();
  };

  const requireSync: MiddlewareHandler<Env> = async (c, next) => {
    if (!planOf(c.get('user'), now()).syncEnabled) throw paymentRequired();
    await next();
  };

  const requireAdmin: MiddlewareHandler<Env> = async (c, next) => {
    if (!config.adminToken) throw notFound();
    const m = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '');
    if (!m || !safeEqual(m[1], config.adminToken)) throw unauthorized('Admin token required');
    await next();
  };

  const limit = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.json({ error: 'Request is too large', code: 'too_large' }, 413) });

  // -- app ----------------------------------------------------------------------

  const onError = (err: Error, c: Context) => {
    if (err instanceof ApiError) return c.json({ error: err.message, code: err.code }, err.status);
    if (err instanceof HTTPException) {
      const { status, code } = errorStatus(err.status);
      return c.json({ error: err.message || 'Request failed', code }, status);
    }
    console.error('Unhandled error:', err instanceof Error ? `${err.name}: ${err.message}` : 'unknown');
    return c.json({ error: 'Something went wrong. Please try again.', code: 'server_error' }, 500);
  };

  const app = new Hono<Env>();
  app.use(
    '*',
    secureHeaders({
      crossOriginResourcePolicy: 'cross-origin',
      crossOriginOpenerPolicy: 'same-origin',
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use(
    '*',
    cors({
      origin: (origin) => (config.allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type', 'x-blob-mime'],
      exposeHeaders: ['x-blob-mime'],
      maxAge: 600,
    }),
  );
  app.onError(onError);
  app.notFound((c) => c.json({ error: 'Not found', code: 'not_found' }, 404));

  const api = new Hono<Env>();
  api.onError(onError);
  api.notFound((c) => c.json({ error: 'Not found', code: 'not_found' }, 404));
  api.use('*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  api.get('/health', (c) => c.json({ ok: true, time: now() }));

  // -- auth -------------------------------------------------------------------

  api.post('/auth/prelogin', limit(4096), async (c) => {
    const { email } = await readJson(c, z.object({ email: emailSchema }));
    limitAuth(c, email);
    const u = await findUser(email);
    const res: PreloginRes = u
      ? { salt: u.kdf_salt, iterations: u.kdf_iterations }
      : { salt: fakeBytes(config.serverSecret, 'salt:' + email, 16).toString('base64'), iterations: LIMITS.kdfIterations };
    return c.json(res);
  });

  api.post('/auth/register', limit(16_384), async (c) => {
    if (!limiter.hit('register:' + clientIp(c), config.rateLimits.registerPerIp, 3_600_000)) throw rateLimited();
    const body = await readJson(
      c,
      z.object({
        email: emailSchema,
        authKey: authKeySchema,
        keyBundle: keyBundleSchema,
        recovery: recoverySchema,
        deviceName: deviceNameSchema,
      }),
    );
    if (await findUser(body.email)) throw new ApiError(409, 'email_taken', 'An account with this email already exists');
    const auth = await hashSecret(decodeB64(body.authKey)!, N);
    const rec = await hashSecret(decodeB64(body.recovery.authKey)!, N);
    const t = now();
    const id = crypto.randomUUID();
    try {
      const res = await db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO users (id, email, auth_salt, auth_hash, kdf_salt, kdf_iterations, key_iv, key_ct,
             rec_salt, rec_iterations, rec_iv, rec_ct, rec_auth_salt, rec_auth_hash, created_at, trial_ends_at, premium_until, storage_used)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NULL,0)`,
          [
            id,
            body.email,
            auth.salt,
            auth.hash,
            body.keyBundle.salt,
            body.keyBundle.iterations,
            body.keyBundle.iv,
            body.keyBundle.ct,
            body.recovery.salt,
            body.recovery.iterations,
            body.recovery.iv,
            body.recovery.ct,
            rec.salt,
            rec.hash,
            t,
            config.trialDays > 0 ? t + config.trialDays * DAY : null,
          ],
        );
        const token = await createSession(tx, id, body.deviceName);
        return sessionRes(await getUser(tx, id), token);
      });
      return c.json(res, 201);
    } catch (e) {
      if ((e as { code?: string }).code === '23505') {
        throw new ApiError(409, 'email_taken', 'An account with this email already exists');
      }
      throw e;
    }
  });

  api.post('/auth/login', limit(4096), async (c) => {
    const body = await readJson(c, z.object({ email: emailSchema, authKey: authKeySchema, deviceName: deviceNameSchema }));
    limitAuth(c, body.email);
    const u = await findUser(body.email);
    if (!u) {
      await dummyCheck();
      throw invalidCredentials();
    }
    if (!(await checkAuthKey(u, body.authKey))) throw invalidCredentials();
    const token = await createSession(db, u.id, body.deviceName);
    return c.json(sessionRes(u, token));
  });

  api.post('/auth/logout', requireAuth, async (c) => {
    await db.query('DELETE FROM sessions WHERE id = $1', [c.get('sessionId')]);
    return c.body(null, 204);
  });

  api.get('/auth/me', requireAuth, (c) => c.json<MeRes>({ user: userInfo(c.get('user')) }));

  api.post('/auth/password', requireAuth, limit(8192), async (c) => {
    const u = c.get('user');
    const body = await readJson(
      c,
      z.object({
        authKey: authKeySchema,
        newAuthKey: authKeySchema,
        keyBundle: keyBundleSchema,
        signOutOthers: z.boolean().optional(),
      }),
    );
    limitAuth(c, u.email);
    if (!(await checkAuthKey(u, body.authKey))) throw invalidCredentials();
    const auth = await hashSecret(decodeB64(body.newAuthKey)!, N);
    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE users SET auth_salt = $1, auth_hash = $2, kdf_salt = $3, kdf_iterations = $4, key_iv = $5, key_ct = $6
          WHERE id = $7`,
        [auth.salt, auth.hash, body.keyBundle.salt, body.keyBundle.iterations, body.keyBundle.iv, body.keyBundle.ct, u.id],
      );
      if (body.signOutOthers) {
        await tx.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [u.id, c.get('sessionId')]);
      }
    });
    return c.body(null, 204);
  });

  api.post('/auth/recovery', requireAuth, limit(8192), async (c) => {
    const u = c.get('user');
    const body = await readJson(c, z.object({ authKey: authKeySchema, recovery: recoverySchema }));
    limitAuth(c, u.email);
    if (!(await checkAuthKey(u, body.authKey))) throw invalidCredentials();
    const rec = await hashSecret(decodeB64(body.recovery.authKey)!, N);
    await db.query(
      `UPDATE users SET rec_salt = $1, rec_iterations = $2, rec_iv = $3, rec_ct = $4, rec_auth_salt = $5, rec_auth_hash = $6
        WHERE id = $7`,
      [body.recovery.salt, body.recovery.iterations, body.recovery.iv, body.recovery.ct, rec.salt, rec.hash, u.id],
    );
    return c.body(null, 204);
  });

  api.post('/auth/recover/start', limit(4096), async (c) => {
    const { email } = await readJson(c, z.object({ email: emailSchema }));
    limitAuth(c, email);
    const u = await findUser(email);
    const s = config.serverSecret;
    const res: RecoverStartRes = {
      recovery: u
        ? recoveryOf(u)
        : {
            salt: fakeBytes(s, 'rsalt:' + email, 16).toString('base64'),
            iterations: config.fakeRecoveryIterations,
            iv: fakeBytes(s, 'riv:' + email, 12).toString('base64'),
            ct: fakeBytes(s, 'rct:' + email, 48).toString('base64'),
          },
    };
    return c.json(res);
  });

  api.post('/auth/recover/finish', limit(8192), async (c) => {
    const body = await readJson(
      c,
      z.object({
        email: emailSchema,
        recoveryAuthKey: authKeySchema,
        newAuthKey: authKeySchema,
        keyBundle: keyBundleSchema,
        deviceName: deviceNameSchema,
      }),
    );
    limitAuth(c, body.email);
    const u = await findUser(body.email);
    if (!u) {
      await dummyCheck();
      throw invalidCredentials();
    }
    if (!(await verifySecret(decodeB64(body.recoveryAuthKey)!, u.rec_auth_salt, u.rec_auth_hash, N))) {
      throw invalidCredentials();
    }
    const auth = await hashSecret(decodeB64(body.newAuthKey)!, N);
    const res = await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE users SET auth_salt = $1, auth_hash = $2, kdf_salt = $3, kdf_iterations = $4, key_iv = $5, key_ct = $6
          WHERE id = $7`,
        [auth.salt, auth.hash, body.keyBundle.salt, body.keyBundle.iterations, body.keyBundle.iv, body.keyBundle.ct, u.id],
      );
      await tx.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
      const token = await createSession(tx, u.id, body.deviceName);
      return sessionRes(await getUser(tx, u.id), token);
    });
    return c.json(res);
  });

  api.post('/account/delete', requireAuth, limit(4096), async (c) => {
    const u = c.get('user');
    const { authKey } = await readJson(c, z.object({ authKey: authKeySchema }));
    limitAuth(c, u.email);
    if (!(await checkAuthKey(u, authKey))) throw invalidCredentials();
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM items WHERE user_id = $1', [u.id]);
      await tx.query('DELETE FROM blobs WHERE user_id = $1', [u.id]);
      await tx.query('DELETE FROM users WHERE id = $1', [u.id]);
    });
    return c.body(null, 204);
  });

  // -- sessions -----------------------------------------------------------------

  api.get('/sessions', requireAuth, async (c) => {
    const rows = await db.query<{ id: string; device_name: string; created_at: number; last_used_at: number }>(
      'SELECT id, device_name, created_at, last_used_at FROM sessions WHERE user_id = $1 ORDER BY last_used_at DESC',
      [c.get('user').id],
    );
    const res: SessionsRes = {
      sessions: rows.map((r) => ({
        id: r.id,
        deviceName: r.device_name,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
        current: r.id === c.get('sessionId'),
      })),
    };
    return c.json(res);
  });

  api.delete('/sessions/:id', requireAuth, async (c) => {
    const rows = await db.query('DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING id', [
      c.req.param('id'),
      c.get('user').id,
    ]);
    if (!rows.length) throw notFound('Device not found');
    return c.body(null, 204);
  });

  // -- sync ---------------------------------------------------------------------

  api.get('/sync/pull', requireAuth, async (c) => {
    const since = Math.max(0, Math.floor(Number(c.req.query('since') ?? 0)) || 0);
    const limitParam = Math.floor(Number(c.req.query('limit') ?? LIMITS.pullLimit)) || LIMITS.pullLimit;
    const max = Math.min(Math.max(1, limitParam), LIMITS.pullLimit);
    const rows = await db.query<ItemRow>(
      `SELECT id, updated_at, tomb, iv, ct, size, seq FROM items
        WHERE user_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3`,
      [c.get('user').id, since, max + 1],
    );
    const page = rows.slice(0, max);
    const res: PullRes = {
      items: page.map(toItemOut),
      cursor: page.length ? page[page.length - 1].seq : since,
      more: rows.length > max,
    };
    return c.json(res);
  });

  api.post('/sync/push', requireAuth, requireSync, limit(24 * 1024 * 1024), async (c) => {
    const user = c.get('user');
    const { items } = await readJson(c, z.object({ items: z.array(syncItemSchema).max(LIMITS.pushItems) }));
    const res = await db.transaction(async (tx) => {
      await lockUser(tx, user.id);
      const accepted: string[] = [];
      const conflicts: SyncItemOut[] = [];
      let delta = 0;
      for (const it of items) {
        const tomb = !!it.tomb;
        const iv = tomb ? null : it.iv!;
        const ct = tomb ? null : it.ct!;
        const size = ct ? ct.length : 0;
        const cur = (
          await tx.query<ItemRow>(
            'SELECT id, updated_at, tomb, iv, ct, size, seq FROM items WHERE user_id = $1 AND id = $2',
            [user.id, it.id],
          )
        )[0];
        if (!cur) {
          await tx.query(
            `INSERT INTO items (user_id, id, updated_at, tomb, iv, ct, size, seq)
             VALUES ($1, $2, $3, $4, $5, $6, $7, nextval('item_seq'))`,
            [user.id, it.id, it.updatedAt, tomb, iv, ct, size],
          );
          delta += size;
          accepted.push(it.id);
        } else if (it.updatedAt > cur.updated_at) {
          await tx.query(
            `UPDATE items SET updated_at = $3, tomb = $4, iv = $5, ct = $6, size = $7, seq = nextval('item_seq')
              WHERE user_id = $1 AND id = $2`,
            [user.id, it.id, it.updatedAt, tomb, iv, ct, size],
          );
          delta += size - cur.size;
          accepted.push(it.id);
        } else if (it.updatedAt === cur.updated_at && tomb === cur.tomb && iv === cur.iv && ct === cur.ct) {
          accepted.push(it.id); // the same change sent again
        } else {
          conflicts.push(toItemOut(cur));
        }
      }
      if (delta > 0) {
        const limitBytes = planOf(user, now()).storageLimit;
        const fresh = await getUser(tx, user.id);
        if (fresh.storage_used + delta > limitBytes) throw tooLarge('Your storage is full');
      }
      if (delta !== 0) await tx.query('UPDATE users SET storage_used = storage_used + $1 WHERE id = $2', [delta, user.id]);
      const cursor =
        (await tx.query<{ m: number }>('SELECT COALESCE(MAX(seq), 0)::bigint AS m FROM items WHERE user_id = $1', [user.id]))[0]
          ?.m ?? 0;
      const out: PushRes = { accepted, conflicts, cursor: Number(cursor) };
      return out;
    });
    return c.json(res);
  });

  // -- blobs --------------------------------------------------------------------

  const blobId = (c: Context): string => {
    const id = c.req.param('id') ?? '';
    if (!BLOB_ID.test(id)) throw badRequest('Invalid file id');
    return id;
  };

  api.get('/blobs', requireAuth, async (c) => {
    const rows = await db.query<{ id: string }>('SELECT id FROM blobs WHERE user_id = $1 ORDER BY id', [c.get('user').id]);
    return c.json<BlobListRes>({ ids: rows.map((r) => r.id) });
  });

  api.put('/blobs/:id', requireAuth, requireSync, limit(LIMITS.blobBytes + 1024), async (c) => {
    const user = c.get('user');
    const id = blobId(c);
    const mimeHeader = c.req.header('x-blob-mime') ?? 'application/octet-stream';
    if (!MIME.test(mimeHeader)) throw badRequest('Invalid x-blob-mime');
    const data = new Uint8Array(await c.req.arrayBuffer());
    if (data.length > LIMITS.blobBytes) throw tooLarge('File is too large');
    if (data.length < 12 + 16) throw badRequest('Body must be iv followed by ciphertext');
    await db.transaction(async (tx) => {
      await lockUser(tx, user.id);
      const old = (await tx.query<{ size: number }>('SELECT size FROM blobs WHERE user_id = $1 AND id = $2', [user.id, id]))[0];
      const delta = data.length - (old?.size ?? 0);
      const fresh = await getUser(tx, user.id);
      if (delta > 0 && fresh.storage_used + delta > planOf(fresh, now()).storageLimit) throw tooLarge('Your storage is full');
      await tx.query(
        `INSERT INTO blobs (user_id, id, mime, data, size, created_at) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, size = EXCLUDED.size`,
        [user.id, id, mimeHeader.toLowerCase(), data, data.length, now()],
      );
      if (delta !== 0) await tx.query('UPDATE users SET storage_used = storage_used + $1 WHERE id = $2', [delta, user.id]);
    });
    return c.body(null, 204);
  });

  api.get('/blobs/:id', requireAuth, async (c) => {
    const row = (
      await db.query<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM blobs WHERE user_id = $1 AND id = $2', [
        c.get('user').id,
        blobId(c),
      ])
    )[0];
    if (!row) throw notFound('File not found');
    return c.body(new Uint8Array(row.data), 200, {
      'Content-Type': 'application/octet-stream',
      'x-blob-mime': row.mime,
    });
  });

  api.delete('/blobs/:id', requireAuth, async (c) => {
    const user = c.get('user');
    const id = blobId(c);
    await db.transaction(async (tx) => {
      await lockUser(tx, user.id);
      const rows = await tx.query<{ size: number }>('DELETE FROM blobs WHERE user_id = $1 AND id = $2 RETURNING size', [user.id, id]);
      if (rows[0]) await tx.query('UPDATE users SET storage_used = GREATEST(storage_used - $1, 0) WHERE id = $2', [rows[0].size, user.id]);
    });
    return c.body(null, 204);
  });

  // -- billing ------------------------------------------------------------------

  api.get('/billing/plans', (c) => {
    const res: PlansRes = {
      plans: [
        { id: 'monthly', name: 'Monthly', price: config.priceMonthly, days: 30 },
        { id: 'yearly', name: 'Yearly', price: config.priceYearly, days: 365 },
      ],
      checkoutUrl: config.checkoutUrl,
      trialDays: config.trialDays,
    };
    return c.json(res);
  });

  api.post('/billing/redeem', requireAuth, limit(4096), async (c) => {
    const user = c.get('user');
    if (!limiter.hit('redeem:' + user.id, config.rateLimits.authPerEmail, 60_000)) throw rateLimited();
    const { code } = await readJson(c, z.object({ code: z.string().min(4).max(64) }));
    const normalized = normalizeRedeemCode(code);
    const t = now();
    const updated = await db.transaction(async (tx) => {
      const rows = await tx.query<{ days: number }>(
        'SELECT days FROM redeem_codes WHERE code = $1 AND used_by IS NULL FOR UPDATE',
        [normalized],
      );
      if (!rows[0]) throw notFound('This code is not valid or has already been used');
      await tx.query('UPDATE redeem_codes SET used_by = $1, used_at = $2 WHERE code = $3', [user.id, t, normalized]);
      await tx.query(
        'UPDATE users SET premium_until = GREATEST(COALESCE(premium_until, 0), $1::bigint) + $2::bigint WHERE id = $3',
        [t, rows[0].days * DAY, user.id],
      );
      return getUser(tx, user.id);
    });
    return c.json<MeRes>({ user: userInfo(updated) });
  });

  // -- admin --------------------------------------------------------------------

  api.post('/admin/codes', requireAdmin, limit(4096), async (c) => {
    const { days, count } = await readJson(
      c,
      z.object({ days: z.number().int().min(1).max(3650), count: z.number().int().min(1).max(1000) }),
    );
    const codes = await createRedeemCodes(db, days, count, now());
    return c.json({ codes });
  });

  api.get('/admin/stats', requireAdmin, async (c) => {
    const t = now();
    const [u] = await db.query<{ users: number; premium: number; trial: number }>(
      `SELECT COUNT(*)::int AS users,
              COUNT(*) FILTER (WHERE premium_until > $1)::int AS premium,
              COUNT(*) FILTER (WHERE (premium_until IS NULL OR premium_until <= $1) AND trial_ends_at > $1)::int AS trial
         FROM users`,
      [t],
    );
    const [i] = await db.query<{ items: number }>('SELECT COUNT(*)::int AS items FROM items');
    const [b] = await db.query<{ bytes: number }>('SELECT COALESCE(SUM(size), 0)::bigint AS bytes FROM blobs');
    return c.json({ users: u.users, premium: u.premium, trial: u.trial, items: i.items, blobsBytes: Number(b.bytes) });
  });

  // -- push reminders -----------------------------------------------------------

  api.get('/push/key', (c) => {
    if (!config.vapid) throw notFound('Reminders are not available on this server');
    return c.json({ publicKey: config.vapid.publicKey });
  });

  api.post('/push/subscribe', requireAuth, limit(8192), async (c) => {
    if (!config.vapid) throw notFound('Reminders are not available on this server');
    const user = c.get('user');
    if (!planOf(user, now()).syncEnabled) throw paymentRequired();
    const body = await readJson(
      c,
      z.object({
        subscription: z.object({
          endpoint: z.string().max(1000).regex(/^https:\/\/[^\s]+$/, 'endpoint must be an https URL'),
          keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
        }),
        reminder: z.object({
          time: z.string().regex(TIME, 'time must be HH:MM'),
          timezone: z.string().max(64).refine(validTimeZone, 'Unknown time zone'),
          days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        }),
      }),
    );
    const days = [...new Set(body.reminder.days)].sort().join(',');
    await db.query(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, remind_time, timezone, days, last_sent_date, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
         remind_time = EXCLUDED.remind_time, timezone = EXCLUDED.timezone, days = EXCLUDED.days`,
      [
        body.subscription.endpoint,
        user.id,
        body.subscription.keys.p256dh,
        body.subscription.keys.auth,
        body.reminder.time,
        body.reminder.timezone,
        days,
        now(),
      ],
    );
    return c.body(null, 204);
  });

  api.post('/push/unsubscribe', requireAuth, limit(4096), async (c) => {
    const { endpoint } = await readJson(c, z.object({ endpoint: z.string().min(1).max(1000) }));
    await db.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, c.get('user').id]);
    return c.body(null, 204);
  });

  app.route(API_PREFIX, api);
  return app;
}

/** Creates single-use Premium codes (also used by scripts/codes.ts). */
export async function createRedeemCodes(db: Db, days: number, count: number, t = Date.now()): Promise<string[]> {
  const codes: string[] = [];
  while (codes.length < count) {
    const code = newRedeemCode();
    const rows = await db.query(
      'INSERT INTO redeem_codes (code, days, created_at) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING RETURNING code',
      [code, days, t],
    );
    if (rows.length) codes.push(code);
  }
  return codes;
}
