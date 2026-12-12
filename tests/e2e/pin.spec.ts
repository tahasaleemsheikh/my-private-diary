import { expect, test, type Locator } from '@playwright/test';
import { go, setupDiary, unlock } from './helpers';

async function tapPin(scope: Locator, pin: string) {
  for (const d of pin) await scope.getByRole('button', { name: d, exact: true }).click();
}

test('4-digit PIN unlock: set, wrong PIN counted, right PIN opens, password still works', async ({ page }) => {
  test.setTimeout(120_000);
  await setupDiary(page);
  await go(page, '/settings');

  await page.getByRole('switch', { name: /Unlock with PIN/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Choose a 4-digit PIN')).toBeVisible();
  // Easy PINs are refused.
  await tapPin(dialog, '1234');
  await expect(dialog.getByText(/Avoid counting digits/)).toBeVisible();
  await tapPin(dialog, '2580');
  await expect(dialog.getByText('Confirm your PIN')).toBeVisible();
  await tapPin(dialog, '2580');
  await expect(page.getByText('PIN unlock is on')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('switch', { name: /Unlock with PIN/ })).toBeChecked();

  // A reload locks the diary and shows the PIN pad.
  await page.reload();
  await expect(page.getByText('Enter your PIN')).toBeVisible();
  const lock = page.locator('.lock-card');
  await tapPin(lock, '1357');
  await expect(page.getByText('Wrong PIN. 4 tries left.')).toBeVisible({ timeout: 20_000 });
  await tapPin(lock, '2580');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 20_000 });

  // The password always works too.
  await page.reload();
  await page.getByRole('button', { name: 'Use password instead' }).click();
  await unlock(page);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 20_000 });

  // Turning it off brings back the password screen.
  await page.getByRole('switch', { name: /Unlock with PIN/ }).click();
  await expect(page.getByText('PIN unlock is off')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible();
  await expect(page.getByText('Enter your PIN')).toHaveCount(0);
});
