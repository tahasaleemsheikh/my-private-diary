import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { go, setupDiary, unlock } from './helpers';

test('backup, delete everything, restore from the backup file', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'File download is tested on desktop; phones use the share sheet.');
  await setupDiary(page);
  await go(page, '/entry/new');
  await page.getByLabel('Title').fill('Backed up memory');
  await page.getByLabel('Write your entry').fill('This should come back after restoring.');
  await expect(page.getByText('Saved')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();

  await go(page, '/settings');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up now' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.diary$/);
  const file = info.outputPath('backup.diary');
  await download.saveAs(file);
  const text = await readFile(file, 'utf8');
  expect(text).not.toContain('Backed up memory');

  // Wipe the device.
  await page.getByRole('button', { name: /Delete everything/ }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('DELETE');
  await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).last().click();
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible();

  // Restore.
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Restore from a backup' }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
  await unlock(page);
  await go(page, '/journal');
  await expect(page.getByText('Backed up memory')).toBeVisible();
});

test('navigation: tab bar on phones, sidebar on desktop', async ({ page }, info) => {
  await setupDiary(page);
  if (info.project.name === 'android') {
    const tabbar = page.locator('nav.tabbar');
    await expect(tabbar).toBeVisible();
    await expect(page.locator('nav.sidebar')).toBeHidden();
    await tabbar.getByRole('button', { name: 'Money' }).click();
    await expect(page).toHaveURL(/#\/money/);
    await tabbar.getByRole('button', { name: 'More' }).click();
    await page.locator('main').getByText('Settings', { exact: true }).first().click();
    await expect(page).toHaveURL(/#\/settings/);
  } else {
    const sidebar = page.locator('nav.sidebar');
    await expect(sidebar).toBeVisible();
    await expect(page.locator('nav.tabbar')).toBeHidden();
    await sidebar.getByRole('link', { name: 'Notes' }).click();
    await expect(page).toHaveURL(/#\/notes/);
  }
});

test('every main screen opens without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await setupDiary(page);
  for (const path of ['/', '/journal', '/journal?view=calendar', '/money', '/recurring', '/notes', '/insights', '/search', '/settings', '/settings/categories', '/settings/journals', '/settings/budgets', '/trash', '/more', '/print', '/entry/new', '/expense/new', '/note/new', '/review', '/day', '/import', '/wallets', '/goals', '/account']) {
    await go(page, path);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForTimeout(150);
  }
  expect(errors).toEqual([]);
});

test('an old link to the Premium page opens Account & sync instead', async ({ page }) => {
  await setupDiary(page);
  await go(page, '/premium');
  await expect(page).toHaveURL(/#\/account$/);
  await expect(page.getByText('Free. Sync your diary across phone and PC, end-to-end encrypted.', { exact: false })).toBeVisible();
});

test('no horizontal scrolling on phone screens', async ({ page }, info) => {
  test.skip(info.project.name !== 'android', 'phone only');
  await setupDiary(page);
  for (const path of ['/', '/journal', '/money', '/notes', '/insights', '/settings', '/more', '/entry/new', '/expense/new', '/review', '/day', '/import', '/account']) {
    await go(page, path);
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `page ${path} scrolls sideways`).toBeLessThanOrEqual(1);
  }
});
