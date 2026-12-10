import { expect, test } from '@playwright/test';
import { gotoAuthenticatedDashboard } from './helpers.js';

test('enforces strict Persian RTL defaults, zero native time inputs, and zero font-mono classes', async ({
  page,
}) => {
  await gotoAuthenticatedDashboard(page);

  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

  await expect(page.locator('input[type="time"]')).toHaveCount(0);
  await expect(page.locator('.font-mono')).toHaveCount(0);
});

test('renders 100% pure English LTR with zero leftover Persian characters or digits', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('samaan.prefs.v1', JSON.stringify({ language: 'en' }));
  });

  await gotoAuthenticatedDashboard(page);

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  const bodyText = await page.evaluate(() => document.body.textContent ?? '');
  expect(bodyText).not.toMatch(/[\u0600-\u06FF\u06F0-\u06F9]/);
});
