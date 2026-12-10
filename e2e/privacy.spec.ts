import { expect, test } from '@playwright/test';
import { gotoAuthenticatedDashboard } from './helpers.js';

test('Alt+H toggles Privacy Blur Curtain cleanly', async ({ page }) => {
  await gotoAuthenticatedDashboard(page);

  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'off');

  await page.keyboard.press('Alt+KeyH');
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');

  await page.keyboard.press('Alt+KeyH');
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'off');
});
