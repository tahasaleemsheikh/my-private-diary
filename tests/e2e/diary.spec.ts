import { expect, test } from '@playwright/test';
import { go, lockViaReload, rawStoredText, setupDiary, unlock } from './helpers';

test('write an entry; it is listed, searchable, encrypted at rest and survives locking', async ({ page }) => {
  await setupDiary(page);
  await page.getByRole('button', { name: 'Write entry' }).click();

  await page.getByRole('radio', { name: 'Great' }).click();
  await page.getByLabel('Title').fill('Picnic by the lake');
  await page.getByLabel('Write your entry').fill('We ate SecretPineapple sandwiches and watched the ducks.');
  await page.getByLabel('Add tag').fill('family');
  await page.getByLabel('Add tag').press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click();
  await go(page, '/journal');
  await expect(page.getByText('Picnic by the lake')).toBeVisible();

  // Nothing readable is stored on disk.
  const raw = await rawStoredText(page);
  expect(raw.length).toBeGreaterThan(0);
  expect(raw).not.toContain('SecretPineapple');
  expect(raw).not.toContain('Picnic');

  // Search finds it by word and by tag.
  await go(page, '/search');
  await page.getByLabel('Search everything').fill('pineapple');
  await expect(page.getByText('Picnic by the lake')).toBeVisible();
  await page.getByLabel('Search everything').fill('#family');
  await expect(page.getByText('Picnic by the lake')).toBeVisible();

  // Still there after locking and unlocking.
  await lockViaReload(page);
  await unlock(page);
  await go(page, '/journal');
  await expect(page.getByText('Picnic by the lake')).toBeVisible();
});

test('calendar view and moving an entry to the trash and back', async ({ page }) => {
  await setupDiary(page);
  await go(page, '/entry/new');
  await page.getByLabel('Title').fill('Rainy Tuesday');
  await page.getByLabel('Write your entry').fill('It rained all day.');
  await expect(page.getByText('Saved')).toBeVisible();

  await page.getByRole('button', { name: 'Delete entry' }).click();
  // Some builds confirm first; accept if asked.
  const confirm = page.getByRole('dialog').getByRole('button', { name: /delete|move|trash/i });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await expect(page.getByText('Moved to trash')).toBeVisible();

  await go(page, '/trash');
  await expect(page.getByText('Rainy Tuesday')).toBeVisible();
  await page.getByRole('button', { name: 'Restore' }).first().click();
  await go(page, '/journal');
  await expect(page.getByText('Rainy Tuesday')).toBeVisible();

  await page.getByRole('button', { name: 'Calendar view' }).click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
});

test('mood from the home screen starts an entry with that mood', async ({ page }) => {
  await setupDiary(page);
  await page.getByRole('radio', { name: 'Good' }).first().click();
  await expect(page.getByLabel('Write your entry')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Good' })).toHaveAttribute('aria-checked', 'true');
});
