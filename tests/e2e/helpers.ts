import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Correct-Horse-42';
const RECOVERY_RE = /[0-9A-Z]{4}(?:-[0-9A-Z]{4}){7}/;

/** Runs first-time setup and lands on Home. Returns the recovery key shown. */
export async function setupDiary(page: Page, opts: { name?: string; currency?: string } = {}) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create diary' }).click();

  const keyBox = page.getByTestId('recovery-key');
  await expect(keyBox).toHaveText(RECOVERY_RE, { timeout: 20_000 });
  const recoveryKey = ((await keyBox.textContent()) ?? '').replace(/\s+/g, '').match(RECOVERY_RE)![0];
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await page.getByLabel('I have saved my recovery key').check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Your name').fill(opts.name ?? 'Taha');
  await page.getByLabel('Currency').selectOption(opts.currency ?? 'PKR');
  await page.getByRole('button', { name: 'Start writing' }).click();
  await expect(page.getByRole('button', { name: 'Write entry' })).toBeVisible({ timeout: 20_000 });
  return { recoveryKey };
}

/** In-app navigation without reloading (a reload locks the diary, by design). */
export async function go(page: Page, path: string) {
  await page.evaluate((p) => {
    location.hash = '#' + p;
  }, path);
}

export async function unlock(page: Page, password = PASSWORD) {
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
}

export async function lockViaReload(page: Page) {
  await page.reload();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
}

/** Reads the raw encrypted bytes stored in IndexedDB as text. */
export async function rawStoredText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const req = indexedDB.open('my-private-diary');
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    const rows = await new Promise<{ id: string; data?: { ct: Uint8Array } }[]>((res, rej) => {
      const r = db.transaction('records').objectStore('records').getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    db.close();
    const dec = new TextDecoder('latin1');
    return rows.map((r) => (r.data ? dec.decode(r.data.ct) : '')).join('|');
  });
}
