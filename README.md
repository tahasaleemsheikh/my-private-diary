# My Private Diary

A private diary, expense tracker and notes app for phones and computers.
Everything is encrypted on the device, and it works offline.

It installs like a normal app:
- **Android:** open the site in Chrome, then choose **Install app** (or **Add to Home screen**).
- **Windows / Mac:** open the site in Chrome or Edge, then click the install icon in the address bar.

## Features

**Diary**
- Entries with mood, tags, photos, favourites, date and time
- Several journals (Personal, Work, Travel…)
- Calendar view with mood colours, plus "On this day" memories
- Writing prompts and templates (gratitude, daily reflection, travel log…)
- Writing streaks, word counts, mood statistics and a "Year in pixels" view
- Print or save as PDF; export to Markdown

**Money**
- Add an expense in three taps; record income too
- Categories with emoji, monthly and per-category budgets with warnings
- Recurring monthly payments (rent, bills, salary)
- Monthly summary, spending by category, a 6- and 12-month trend
- CSV export for Excel or Google Sheets

**Notes**
- Notes and checklists, colours, pinning, search

**Privacy and safety**
- AES-256-GCM encryption with a key derived from your password (PBKDF2-SHA256, 600,000 rounds)
- A recovery key in case you forget your password
- Auto-lock after inactivity
- Trash with 30-day restore
- Encrypted backup file that can be restored or merged on another device
- No account, no server, no ads, no tracking

## Development

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run test:e2e     # end-to-end tests (desktop + Android phone screen)
npm run test:all     # typecheck + unit + build + end-to-end
npm run build        # production build in dist/
```

Pushing to `main` runs the tests and publishes to GitHub Pages; see `.github/workflows/deploy.yml`.

## How the encryption works

1. A random 256-bit data key encrypts every record and photo with AES-GCM. Each record is bound to its id.
2. That data key is stored only in encrypted form, twice: once under your password and once under your recovery key.
3. Changing the password re-encrypts only the data key, so it is instant.
4. Only an item's id and last-changed time are stored unencrypted, for future sync.
