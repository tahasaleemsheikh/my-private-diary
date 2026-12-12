// Creates single-use Premium codes in the database.
// Run: npm run codes -- <count> <days>      e.g.  npm run codes -- 10 365
import { createRedeemCodes } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';
import { migrate } from '../src/schema.ts';

const count = Number(process.argv[2] ?? 1);
const days = Number(process.argv[3] ?? 30);
if (!Number.isInteger(count) || count < 1 || count > 1000 || !Number.isInteger(days) || days < 1 || days > 3650) {
  console.error('Usage: npm run codes -- <count 1-1000> <days 1-3650>');
  process.exit(1);
}

const config = loadConfig();
const db = await openDb(config);
await migrate(db);
const codes = await createRedeemCodes(db, days, count);
console.log(`${count} code(s), ${days} days of Premium each:\n`);
for (const c of codes) console.log(c);
await db.close();
