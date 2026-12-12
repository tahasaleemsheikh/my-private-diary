import { expect, test } from '@playwright/test';
import { PASSWORD, lockViaReload, setupDiary, unlock } from './helpers';

test('first-time setup, lock and unlock', async ({ page }) => {
  await setupDiary(page);
  await expect(page.getByText(/Taha/).first()).toBeVisible();

  await lockViaReload(page);
  await unlock(page);
  await expect(page.getByRole('button', { name: 'Write entry' })).toBeVisible();
});

test('weak or mismatched passwords are refused', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel('Password', { exact: true }).fill('short');
  await page.getByLabel('Confirm password', { exact: true }).fill('short');
  await expect(page.getByRole('button', { name: 'Create diary' })).toBeDisabled();

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD + 'x');
  await expect(page.getByRole('button', { name: 'Create diary' })).toBeDisabled();
});

test('wrong password shows an error and does not open the diary', async ({ page }) => {
  await setupDiary(page);
  await lockViaReload(page);
  await unlock(page, 'not-my-password');
  await expect(page.getByRole('alert')).toContainText('Wrong password');
  await expect(page.getByRole('button', { name: 'Write entry' })).toHaveCount(0);
});

test('forgot password: recovery key sets a new password', async ({ page }) => {
  const { recoveryKey } = await setupDiary(page);
  await lockViaReload(page);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Recovery key').fill(recoveryKey.toLowerCase());
  await page.getByLabel('New password', { exact: true }).fill('Brand-New-Pass-77');
  await page.getByLabel('Confirm new password').fill('Brand-New-Pass-77');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('button', { name: 'Write entry' })).toBeVisible({ timeout: 20_000 });

  await lockViaReload(page);
  await unlock(page, PASSWORD);
  await expect(page.getByRole('alert')).toContainText('Wrong password');
  await unlock(page, 'Brand-New-Pass-77');
  await expect(page.getByRole('button', { name: 'Write entry' })).toBeVisible();
});

test('a wrong recovery key is rejected', async ({ page }) => {
  await setupDiary(page);
  await lockViaReload(page);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Recovery key').fill('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH');
  await page.getByLabel('New password', { exact: true }).fill('Brand-New-Pass-77');
  await page.getByLabel('Confirm new password').fill('Brand-New-Pass-77');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('That recovery key is not correct.')).toBeVisible({ timeout: 20_000 });
});
