import { expect, test } from '@playwright/test';

test('welcome screen offers the Android app only in an Android browser', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible({ timeout: 20_000 });

  const apkLink = page.getByRole('link', { name: 'Get the Android app (APK)' });
  if (test.info().project.name === 'android') {
    await expect(apkLink).toBeVisible();
    await expect(apkLink).toHaveAttribute('href', /download\/my-private-diary\.apk$/);
    await expect(apkLink).toHaveAttribute('download', /.*/);
  } else {
    await expect(apkLink).toHaveCount(0);
  }
});

test('download page loads and fits the screen', async ({ page }) => {
  // Don't fetch the APK itself: it may not have been built yet.
  await page.route('**/*.apk', (route) => route.abort());

  const res = await page.goto('/download/');
  expect(res?.ok()).toBe(true);
  await expect(page).toHaveTitle('My Private Diary for Android');
  await expect(page.getByRole('heading', { level: 1, name: 'My Private Diary for Android' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How to install' })).toBeVisible();

  const download = page.getByRole('link', { name: 'Download APK' });
  await expect(download).toBeVisible();
  await expect(download).toHaveAttribute('href', 'my-private-diary.apk');
  await expect(download).toHaveAttribute('download', /.*/);
  // Resolves next to the page, wherever the site is hosted.
  expect(await download.evaluate((a: HTMLAnchorElement) => new URL(a.href).pathname)).toMatch(
    /\/download\/my-private-diary\.apk$/,
  );

  await expect(page.getByRole('link', { name: /in your browser/ })).toHaveAttribute('href', '../');
  const icon = page.locator('header img');
  await expect(icon).toHaveAttribute('src', '../icons/icon-192.png');
  await expect.poll(() => icon.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
