import { createApp } from './app.ts';
import type { Config } from './config.ts';
import { pgliteDb, type Db } from './db.ts';
import { migrate } from './schema.ts';

export interface TestClock {
  now(): number;
  set(t: number): void;
  advance(ms: number): void;
}

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    production: false,
    port: 0,
    databaseUrl: null,
    dataDir: ':memory:',
    serverSecret: 'test-secret',
    allowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
    trialDays: 14,
    checkoutUrl: 'https://example.com/buy',
    priceMonthly: '$2.99 / month',
    priceYearly: '$19.99 / year',
    adminToken: 'test-admin',
    vapid: { publicKey: 'BTestVapidPublicKey', privateKey: 'test-private', subject: 'mailto:test@example.com' },
    trustProxy: false,
    scryptN: 1024,
    fakeRecoveryIterations: 10_000,
    rateLimits: { authPerIp: 1e6, authPerEmail: 1e6, registerPerIp: 1e6, perSession: 1e6 },
    ...overrides,
  };
}

export interface TestServer {
  app: ReturnType<typeof createApp>;
  db: Db;
  clock: TestClock;
  config: Config;
  /** A fetch that goes straight into the app (no network). Accepts paths or full URLs. */
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  close(): Promise<void>;
}

/** An in-memory server for tests (server tests and the app↔server integration test). */
export async function createTestServer(
  opts: { config?: Partial<Config>; start?: number } = {},
): Promise<TestServer> {
  let t = opts.start ?? Date.UTC(2026, 0, 15, 12, 0, 0);
  const clock: TestClock = {
    now: () => t,
    set: (v) => {
      t = v;
    },
    advance: (ms) => {
      t += ms;
    },
  };
  const db = await pgliteDb(':memory:');
  await migrate(db);
  const config = testConfig(opts.config);
  const app = createApp({ db, config, now: clock.now });
  return {
    app,
    db,
    clock,
    config,
    fetch: async (input, init) => app.request(input instanceof Request ? input : String(input), init),
    close: () => db.close(),
  };
}
