import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db.ts';
import { startScheduler, webPushSender } from './push.ts';
import { migrate } from './schema.ts';

const config = loadConfig();
const db = await openDb(config);
await migrate(db);

const app = createApp({ db, config });
const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  const store = config.databaseUrl ? 'Postgres' : config.dataDir === ':memory:' ? 'in-memory PGlite' : `PGlite (${config.dataDir})`;
  console.log(`My Private Diary sync server on http://localhost:${info.port}/api/v1 · ${store}`);
  console.log(`Allowed origins: ${config.allowedOrigins.join(', ') || '(none)'}`);
  if (!config.vapid) console.log('Push reminders are off (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to turn them on).');
  if (!config.adminToken) console.log('Admin API is off (set ADMIN_TOKEN to turn it on).');
});

const scheduler = config.vapid ? startScheduler(db, webPushSender(config.vapid)) : null;

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`${signal} received, shutting down…`);
  scheduler?.stop();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
