import { expect, test } from '@playwright/test';
import { gotoAuthenticatedDashboard } from './helpers.js';

test.use({ viewport: { width: 390, height: 844 } });

test('mobile navigation drawer ignores desktop collapsed state and renders full labels', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('samaan.prefs.v1', JSON.stringify({ sidebarCollapsed: true }));
  });

  await gotoAuthenticatedDashboard(page);
  await page.getByTestId('mobile-menu-button').click();

  const drawer = page.getByTestId('mobile-nav-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('داشبورد اجرایی')).toBeVisible();
  await expect(drawer.getByText('پیش‌ورود دوبرگی حراست')).toBeVisible();
});
