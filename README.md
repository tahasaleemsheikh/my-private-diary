<div align="center">

<img src="public/icons/icon-192.png" width="88" alt="" />

# My Private Diary

**Your diary, your spending and your notes in one private app.**
Everything is encrypted on your device, it works offline, and it's free.

[**Open the app**](https://tahasaleemsheikh.github.io/my-private-diary/) ·
[**Download for Android (APK)**](https://tahasaleemsheikh.github.io/my-private-diary/download/) ·
[How the encryption works](#how-the-encryption-works)

<img src="docs/screenshots/home.png" width="200" alt="Home screen with today's entry and a writing streak" />
<img src="docs/screenshots/add-expense.png" width="200" alt="Adding an expense" />
<img src="docs/screenshots/insights.png" width="200" alt="Mood and money insights" />
<img src="docs/screenshots/dark-money.png" width="200" alt="Money screen in dark mode" />

</div>

---

## What makes it different

- **Mood × money.** Most apps keep your diary and your spending in separate places. This app puts
  them together and shows how they connect, for example *"Food & Dining goes up most on low-mood
  days."* All of it is worked out on your device and never uploaded.
- **"Why did I buy it?"** Tag a purchase as *Need*, *Want*, *Impulse* or *Planned*, then see where
  the money really goes.
- **A weekly review.** One page each week with what you wrote, how you felt and what you spent.
- **Private by design.** Your password never leaves the device. Sync is end-to-end encrypted, so
  the server only stores scrambled data it can't read.
- **Free.** There are no ads, no tracking, no trial and no paid tier. Sync, backup and reminders are
  free for everyone.

## Features

<table>
<tr><td valign="top" width="33%">

**📔 Diary**
- Entries with mood, tags, photos and favourites
- Voice notes, plus place and weather (if you allow them)
- Several journals (Personal, Work, Travel…)
- Calendar with mood colours
- "On this day" memories
- Writing prompts and templates
- Streaks, word counts, Year in pixels
- A day page: everything from one day
- Print, save as PDF, export to Markdown

</td><td valign="top" width="33%">

**💸 Money**
- Add an expense in three taps; income too
- Wallets for cash, bank, JazzCash and Easypaisa, with transfers between them
- Budgets for the month and per category
- Savings goals
- Recurring payments (rent, bills, salary)
- "Why did I buy it?" reasons
- Import a bank statement (CSV); it stays on the device
- Trends over 6 and 12 months; CSV export

</td><td valign="top" width="33%">

**🗒️ Notes and more**
- Notes and checklists, colours, pinning
- Search across diary, money and notes
- Mood × money insights
- Weekly review
- Home-screen shortcuts: Write, Expense, Note
- Share text or links into the app
- Light and dark themes
- Short on-device summaries (Chrome's built-in AI, when available)

</td></tr>
</table>

**🔒 Privacy and safety**
- AES-256-GCM encryption with a key made from your password (PBKDF2-SHA256, 600,000 rounds)
- Unlock with a fingerprint or face (WebAuthn), or a 4-digit PIN on your own device
- A recovery key in case you forget your password
- Auto-lock when you're not using it; Trash keeps deleted items for 30 days
- Encrypted backup file that you can restore or merge on another device
- Optional end-to-end encrypted sync between your phone and computer, and reminders

## Install

| Device | How |
|---|---|
| **Android** | [Download the APK](https://tahasaleemsheikh.github.io/my-private-diary/download/) and open it. Or open the site in Chrome and tap **Install app**. |
| **iPhone / iPad** | Open the site in Safari, tap **Share**, then **Add to Home Screen**. |
| **Windows / Mac / Linux** | Open the site in Chrome or Edge, then click the install icon in the address bar. |

After the first visit the app works fully offline.

<p align="center"><img src="docs/screenshots/desktop-home.png" width="720" alt="The app on a computer" /></p>

## How the encryption works

1. A random 256-bit data key encrypts every record, photo and voice note with AES-GCM. Each record
   is bound to its own id, so encrypted records can't be swapped around.
2. That data key is stored only in encrypted form: under your password, under your recovery key,
   and (if you turn them on) under your fingerprint key or your PIN.
3. Changing the password re-encrypts only the data key, so it's instant.
4. **Sync is zero-knowledge.** Your device turns your password into two separate keys. One unlocks
   your data; the other is used only to log in. The server stores a hash of the login key and the
   encrypted items, nothing else. It never sees your password, your data key or anything you write.
5. The PIN is tied to a secret kept on that one device, allows 5 tries, and has to be renewed with
   your password from time to time.

## Tech stack

| Part | Built with |
|---|---|
| App | React 19, TypeScript, Vite, installable offline PWA (vite-plugin-pwa) |
| On-device storage | IndexedDB (`idb`), Web Crypto (AES-GCM, PBKDF2), WebAuthn PRF |
| Sync server | Node 24 + TypeScript, Hono, PostgreSQL (PGlite for local dev and tests), Zod, Web Push |
| Android app | Trusted Web Activity built with Bubblewrap; it runs the same web app |
| Tests | Vitest (unit and integration), Playwright (desktop and Pixel 7 phone) |
| Hosting | GitHub Pages, deployed by GitHub Actions after the tests pass |

## Project layout

```
src/           the app: screens, components, lib (crypto, store, sync, insights…), styles
server/        the sync server (see server/README.md)
shared/        API types shared by the app and the server
android/       script that builds the Android APK and AAB
public/        icons and the /download/ page for the APK
tests/         unit, integration (app + real server) and end-to-end browser tests
docs/          screenshots for this README
```

## Development

```bash
npm install
npm run dev          # http://localhost:5173
npm run server       # sync server on http://localhost:8787 (optional)
npm test             # unit and integration tests
npm run server:test  # server tests
npm run test:e2e     # browser tests (desktop + Android phone screen)
npm run test:all     # all of the above, plus typecheck and build
npm run build        # production build in dist/
```

Pushing to `main` runs the tests and publishes to GitHub Pages; see `.github/workflows/deploy.yml`.
How to run and deploy the sync server is in [server/README.md](server/README.md).

## Android app (APK)

The APK is a Trusted Web Activity: a small Android wrapper that opens the web app full screen, so
it's always up to date.

**Build it**

1. Install JDK 17 into `%USERPROFILE%\.diary-build\jdk` and the Android SDK command-line tools into
   `%USERPROFILE%\.diary-build\android-sdk\cmdline-tools\latest`
   (or use another folder with the same `jdk` and `android-sdk` layout and set `DIARY_BUILD_TOOLS` to it).
2. Run:

   ```bash
   cd android
   npm install
   npm run build
   ```

This makes:
- `android/build/my-private-diary.apk`: the app to install; it's also copied to `public/download/`
- `android/build/my-private-diary.aab`: the bundle for Google Play
- `android/build/assetlinks.json`: proves the site and the app belong together (see below)

**Signing key.** The first build creates a signing key and its password file in
`%USERPROFILE%\.diary-build\signing\` (or `signing` inside `DIARY_BUILD_TOOLS`). Back that folder up
somewhere safe: without it you can't ship updates to phones that already have the app. Never commit it.

**Full screen (no browser bar).** Android only hides the browser bar when `assetlinks.json` is served
at `https://<host>/.well-known/assetlinks.json`, at the root of the domain. For a GitHub Pages project
site that means a separate `<user>.github.io` repository containing `.well-known/assetlinks.json` and
an empty `.nojekyll` file (so the `.well-known` folder is published).

**Release a new version.** Bump `version` in the root `package.json` (the Android version code is
worked out from it), rebuild, and commit the new `public/download/my-private-diary.apk`.
