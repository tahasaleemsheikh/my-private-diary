import { expect, test } from '@playwright/test';
import { go, lockViaReload, setupDiary, unlock } from './helpers';

test('add an expense and an income; totals update', async ({ page }) => {
  await setupDiary(page, { currency: 'PKR' });
  await page.getByRole('button', { name: 'Add expense' }).click();

  await page.getByLabel('Amount').fill('1,250');
  await page.getByRole('button', { name: 'Food & Dining' }).click();
  await page.getByLabel('Note', { exact: true }).fill('Biryani');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await go(page, '/money');
  await expect(page.getByText('Biryani')).toBeVisible();
  await expect(page.getByText(/1,250/).first()).toBeVisible();

  await go(page, '/expense/new');
  await page.getByRole('radio', { name: 'Income' }).click();
  await page.getByLabel('Amount').fill('50000');
  await page.getByRole('button', { name: 'Salary' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await go(page, '/money');
  await expect(page.getByText(/50,000/).first()).toBeVisible();
  // Balance = 50,000 - 1,250
  await expect(page.getByText(/48,750/).first()).toBeVisible();

  await lockViaReload(page);
  await unlock(page);
  await go(page, '/money');
  await expect(page.getByText('Biryani')).toBeVisible();
});

test('Save stays disabled until amount and category are chosen', async ({ page }) => {
  await setupDiary(page);
  await go(page, '/expense/new');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeDisabled();
  await page.getByLabel('Amount').fill('300');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Transport' }).click();
  await expect(save).toBeEnabled();
});

test('notes with a checklist, pinned', async ({ page }) => {
  await setupDiary(page);
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Shopping list');
  await page.getByRole('button', { name: 'Checklist' }).click();
  await page.getByLabel('Add item').fill('Milk');
  await page.getByLabel('Add item').press('Enter');
  await page.getByLabel('Add item').fill('Eggs');
  await page.getByLabel('Add item').press('Enter');
  await page.getByRole('button', { name: 'Pin' }).click();
  await expect(page.getByText('Saved')).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click();
  await go(page, '/notes');
  await expect(page.getByText('Shopping list')).toBeVisible();
  await expect(page.getByText('Pinned')).toBeVisible();
  await expect(page.getByText('Milk')).toBeVisible();
});
