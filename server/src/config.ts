import { fileURLToPath } from 'node:url';

export interface RateLimits {
  /** Login / prelogin / recover attempts per client IP per minute. */
  authPerIp: number;
  /** Attempts per email address per minute. */
  authPerEmail: number;
  /** Account creations per client IP per hour. */
  registerPerIp: number;
  /** Requests per signed-in session per minute. */
  perSession: number;
}

export interface Config {
  production: boolean;
  port: number;
  /** postgres://… connection string; when unset an embedded PGlite database is used. */
  databaseUrl: string | null;
  /** PGlite data directory, or ":memory:". */
  dataDir: string;
  /** Used to derive fake login parameters for unknown emails. Keep it secret and stable. */
  serverSecret: string;
  allowedOrigins: string[];
  trialDays: number;
  checkoutUrl: string | null;
  priceMonthly: string;
  priceYearly: string;
  /** Admin API is disabled when null. */
  adminToken: string | null;
  vapid: { publicKey: string; privateKey: string; subject: string } | null;
  /** Read the client IP from X-Forwarded-For (only behind a trusted proxy). */
  trustProxy: boolean;
  /** scrypt cost for stored auth keys (power of two). */
  scryptN: number;
  /** Iterations reported in fake recovery bundles for unknown emails (match what clients use). */
  fakeRecoveryIterations: number;
  rateLimits: RateLimits;
}

const DEV_SECRET = 'dev-only-secret-change-me';

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../.data', import.meta.url));

function int(v: string | undefined, fallback: number): number {
  const n = v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

/** Reads configuration from environment variables. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const serverSecret = env.SERVER_SECRET || '';
  if (!serverSecret) {
    if (production) throw new Error('SERVER_SECRET must be set in production');
    console.warn('\n⚠️  SERVER_SECRET is not set. Using an insecure development secret. Never do this in production.\n');
  }
  const vapidOk = !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
  return {
    production,
    port: int(env.PORT, 8787),
    databaseUrl: env.DATABASE_URL || null,
    dataDir: env.DATA_DIR || DEFAULT_DATA_DIR,
    serverSecret: serverSecret || DEV_SECRET,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4173')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean),
    trialDays: int(env.TRIAL_DAYS, 14),
    checkoutUrl: env.CHECKOUT_URL || null,
    priceMonthly: env.PRICE_MONTHLY || '$2.99 / month',
    priceYearly: env.PRICE_YEARLY || '$19.99 / year',
    adminToken: env.ADMIN_TOKEN || null,
    vapid: vapidOk
      ? {
          publicKey: env.VAPID_PUBLIC_KEY!,
          privateKey: env.VAPID_PRIVATE_KEY!,
          subject: env.VAPID_SUBJECT || 'mailto:admin@example.com',
        }
      : null,
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    scryptN: int(env.SCRYPT_N, 16384),
    fakeRecoveryIterations: int(env.FAKE_RECOVERY_ITERATIONS, 10_000),
    rateLimits: {
      authPerIp: int(env.RATE_AUTH_PER_IP, 30),
      authPerEmail: int(env.RATE_AUTH_PER_EMAIL, 10),
      registerPerIp: int(env.RATE_REGISTER_PER_IP, 10),
      perSession: int(env.RATE_PER_SESSION, 600),
    },
  };
}
