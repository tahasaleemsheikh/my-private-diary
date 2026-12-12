import { expect, test } from '@playwright/test';
import { go, lockViaReload, setupDiary } from './helpers';

// Fingerprint unlock with a virtual passkey (WebAuthn + PRF) in desktop Chrome.
test('fingerprint unlock opens the diary without the password', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'Uses a Chrome virtual authenticator on the desktop project');

  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  } as never);

  await setupDiary(page);
  await go(page, '/settings');
  const toggle = page.getByRole('switch', { name: /Unlock with fingerprint/ });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.getByText('Fingerprint unlock is on')).toBeVisible({ timeout: 20_000 });
  await expect(toggle).toBeChecked();

  // A reload locks the diary; the fingerprint opens it.
  await lockViaReload(page);
  await page.getByRole('button', { name: 'Unlock with fingerprint' }).click();
  // Unlocked: it returns to the screen that was open (Settings).
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 20_000 });

  // Turning it off removes the button from the lock screen.
  await go(page, '/settings');
  await page.getByRole('switch', { name: /Unlock with fingerprint/ }).click();
  await expect(page.getByText('Fingerprint unlock is off')).toBeVisible();
  await lockViaReload(page);
  await expect(page.getByRole('button', { name: 'Unlock with fingerprint' })).toHaveCount(0);
});
