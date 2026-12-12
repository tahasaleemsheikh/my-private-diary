import { expect, test, type Browser, type Page } from '@playwright/test';
import { PASSWORD, go, setupDiary } from './helpers';

/** A second, separate browser (its own storage), like a second phone or PC. */
async function secondDevice(browser: Browser): Promise<Page> {
  const u = test.info().project.use;
  const ctx = await browser.newContext({
    baseURL: u.baseURL,
    viewport: u.viewport,
    userAgent: u.userAgent,
    deviceScaleFactor: u.deviceScaleFactor,
    isMobile: u.isMobile,
    hasTouch: u.hasTouch,
  });
  return ctx.newPage();
}

async function syncNow(page: Page) {
  await go(page, '/account');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByText(/^Synced ·|Everything is up to date/).first()).toBeVisible({ timeout: 30_000 });
}

test('an account syncs the diary to a second device and back', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const email = `e2e-${test.info().project.name}-${Date.now()}@example.com`;

  // Device 1: an existing diary with one entry signs up.
  await setupDiary(page);
  await page.getByRole('button', { name: 'Write entry' }).click();
  await page.getByLabel('Title').fill('Written on the phone');
  await page.getByLabel('Write your entry').fill('CloudMango is a secret only my devices can read.');
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  await go(page, '/account');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Diary password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('I understand nobody can reset my password without my recovery key').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('I have saved my new recovery key').check({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await syncNow(page);

  // Device 2: a fresh install signs in and gets the entry.
  const page2 = await secondDevice(browser);
  await page2.goto('/');
  await page2.getByRole('button', { name: 'I already have an account' }).click();
  await page2.getByLabel('Email').fill(email);
  await page2.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page2.getByRole('button', { name: 'Sign in' }).click();
  await expect(page2.getByRole('button', { name: 'Write entry' })).toBeVisible({ timeout: 60_000 });
  await go(page2, '/journal');
  await page2.getByText('Written on the phone').click();
  await expect(page2.getByLabel('Write your entry')).toHaveValue(/CloudMango/);

  // An edit on device 2 reaches device 1.
  await page2.getByLabel('Title').fill('Edited on the laptop');
  await expect(page2.getByText('Saved')).toBeVisible();
  await page2.getByRole('button', { name: 'Back' }).click();
  await syncNow(page2);

  await syncNow(page);
  await go(page, '/journal');
  await expect(page.getByText('Edited on the laptop')).toBeVisible();
  await expect(page.getByText('Written on the phone')).toHaveCount(0);
  await page2.context().close();
});
