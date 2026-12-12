# My Private Diary: sync server

A small **zero-knowledge** server that lets one diary sync between a phone and a PC.
It stores only data the device has already encrypted. It can't read diary entries, notes, money records or photos, and it never sees the user's password.

## What the server stores

| Data | What it is |
|---|---|
| Email | Used to sign in |
| `scrypt(authKey)` | A hash of a key derived on the device from the password. The password itself never reaches the server. |
| Key bundle | The diary's data key, encrypted on the device with a key derived from the password |
| Recovery bundle | The same data key, encrypted with the recovery key, plus a hash of the recovery auth key |
| Items | `id`, `updatedAt`, and AES-GCM ciphertext (`iv`, `ct`) for each record; deleted records keep only `id` and `updatedAt` |
| Blobs | Encrypted photos and voice notes (`iv` + ciphertext) |
| Sessions | `sha256(token)`, device name and timestamps |
| Push subscriptions | Browser push endpoint, reminder time, time zone and days. Reminder text is always generic. |

The full contract is in [`../shared/api.ts`](../shared/api.ts).

## Run locally

```bash
cd server
npm install
npm run dev        # http://localhost:8787/api/v1  (data in server/.data, PGlite)
npm test           # 55 tests, in-memory database
npm run typecheck
```

The web app's dev server (`npm run dev` in the repo root) forwards `/api` to `http://localhost:8787`.
This needs Node.js 23.6 or newer, which runs the TypeScript files directly with no build step.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `DATABASE_URL` | – | Postgres connection string. If unset, an embedded PGlite database is used. |
| `DATA_DIR` | `server/.data` | PGlite folder, or `:memory:` |
| `SERVER_SECRET` | dev value | **Required in production.** Long random string. Keep it stable. |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:4173` | Comma-separated web app origins, e.g. `https://you.github.io` |
| `TRIAL_DAYS` | `14` | Free trial of sync for new accounts |
| `CHECKOUT_URL` | – | "Buy Premium" link shown in the app |
| `PRICE_MONTHLY` / `PRICE_YEARLY` | `$2.99 / month` / `$19.99 / year` | Prices shown in the app |
| `ADMIN_TOKEN` | – | Turns on `/admin/*` (create codes, stats) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | – | Turns on daily-reminder push notifications |
| `TRUST_PROXY` | `false` | Set to `1` behind a proxy that sets `X-Forwarded-For` (Render, Railway, Fly) |
| `NODE_ENV` | – | `production` makes `SERVER_SECRET` mandatory |
| `SCRYPT_N` | `16384` | scrypt cost for stored auth hashes |
| `RATE_AUTH_PER_IP`, `RATE_AUTH_PER_EMAIL`, `RATE_REGISTER_PER_IP`, `RATE_PER_SESSION` | 30, 10, 10/h, 600 | Rate limits (per minute unless noted) |

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Push reminders

```bash
npm run vapid    # prints VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, add them to the environment
```

Once a minute the server sends "Time to write about your day ✍️" to each subscription whose local time matches. It sends at most once a day, and only while the user's trial or Premium is active.

## Premium codes

Sell Premium any way you like, for example by bank transfer, JazzCash or Gumroad, then hand out codes:

```bash
npm run codes -- 10 365     # 10 codes, 365 days each (uses DATABASE_URL / DATA_DIR)
# or over HTTP:
curl -X POST https://your-server/api/v1/admin/codes \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"days":30,"count":5}'
```

Users enter a code in the app under **Premium → Redeem code**.

## Deploy

Use a managed Postgres database, such as [Neon](https://neon.tech) or [Supabase](https://supabase.com) (both have free tiers), and any Node or Docker host.

**Render / Railway (Docker):**
1. Create a web service from this repository with Dockerfile path `server/Dockerfile` and the repository root as the build context.
2. Set `DATABASE_URL`, `SERVER_SECRET`, `ALLOWED_ORIGINS=https://<you>.github.io`, `TRUST_PROXY=1` and `NODE_ENV=production`. Optionally set VAPID keys, `ADMIN_TOKEN` and `CHECKOUT_URL`.
3. Health check path: `/api/v1/health`.

**Fly.io:**

```bash
fly launch --dockerfile server/Dockerfile --no-deploy
fly secrets set DATABASE_URL=... SERVER_SECRET=... ALLOWED_ORIGINS=https://<you>.github.io TRUST_PROXY=1 NODE_ENV=production
fly deploy
```

Build the web app with the server's address (see the root README) so the app knows where to sync.

Migrations run automatically at start-up and are safe to run again.
The rate limiter is in memory, so run **one** instance, or put a shared limiter in front before scaling out.
