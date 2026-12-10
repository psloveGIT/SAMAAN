import { expect, test } from '@playwright/test';
import { collectExternalRequests, gotoAuthenticatedDashboard } from './helpers.js';

test('makes zero external network requests across all 4 themes, modes, i18n, and modal', async ({
  page,
}) => {
  const externalRequests = collectExternalRequests(page);

  await gotoAuthenticatedDashboard(page);

  // Verify self-hosted Vazirmatn Variable font is active and loaded locally
  const fontCheck = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      family: getComputedStyle(document.body).fontFamily,
      loaded: document.fonts.check('16px "Vazirmatn Variable"', 'سمان'),
    };
  });
  expect(fontCheck.family).toContain('Vazirmatn');
  expect(fontCheck.loaded).toBe(true);

  // Open Quick Settings and cycle through all 4 official Liquid Glass themes
  await page.getByTestId('quick-settings-button').click();
  await expect(page.getByTestId('quick-settings-drawer')).toBeVisible();

  for (const theme of ['white-blue', 'navy-gold', 'black-silver', 'green-orange'] as const) {
    await page.getByTestId(`theme-option-${theme}`).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  }

  // Toggle Sunlight High-Contrast and Eye-Care inside drawer, then close drawer
  await page.getByTestId('sunlight-mode-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-sunlight', 'on');
  await page.getByTestId('sunlight-mode-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-sunlight', 'off');

  await page.getByTestId('eyecare-mode-toggle').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('quick-settings-drawer')).toBeHidden();

  // Toggle EN/FA language and back
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');

  // Open and close the 3-part scrollable modal
  await page.getByTestId('open-demo-modal').click();
  await expect(page.getByTestId('app-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('app-modal')).toBeHidden();

  expect(externalRequests).toEqual([]);
});
