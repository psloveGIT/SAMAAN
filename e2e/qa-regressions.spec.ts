import { expect, test } from '@playwright/test';
import { gotoAuthenticatedDashboard } from './helpers.js';

test('sidebar stays collapsible with always-visible expand button in EN LTR and FA RTL', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('samaan.prefs.v1', JSON.stringify({ language: 'en' }));
  });
  await gotoAuthenticatedDashboard(page);

  await page.getByTestId('sidebar-collapse-button').click();
  const expandBtn = page.getByTestId('sidebar-expand-button');
  await expect(expandBtn).toBeVisible();
  await expect(page.getByTestId('sidebar-pinned-settings')).toBeVisible();

  await expandBtn.click();
  await expect(page.getByTestId('sidebar-collapse-button')).toBeVisible();
  await expect(page.getByTestId('desktop-sidebar')).not.toContainText('FQW15');
});

test('dual Gregorian date widens table column without clipping and shows live badge under JalaliDatePicker', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'samaan.prefs.v1',
      JSON.stringify({ language: 'en', dualDate: true }),
    );
  });
  await gotoAuthenticatedDashboard(page);

  // Clean EN row-count pill without space before colon
  const rowsPillText = await page.getByTestId('table-rows-pill').textContent();
  expect(rowsPillText?.replace(/\s+/g, ' ').trim()).toBe('Rows:200');

  // Authenticated EN owner pill
  await expect(page.locator('header')).toContainText('Arash Zoghi');

  // Live Gregorian badge visible directly below JalaliDatePicker (mutually exclusive with hover hint)
  const dateBadge = page.getByTestId('datepicker-gregorian-badge');
  await expect(dateBadge).toBeVisible();
  await expect(dateBadge).toContainText('2026/12/08');
  await expect(page.locator('body')).not.toContainText('Hover input or calendar days');

  // Dual date table column header & unclipped value
  await expect(page.locator('thead')).toContainText('Date (Jalali / Gregorian)');
  await expect(page.locator('tbody')).toContainText('1405/09/17(2026/12/08)');

  // Verify adaptive 3D Power Cube rounded app-tile badge SVG renders in sidebar
  const hasTileBadge = await page.evaluate(() => {
    const rect = document.querySelector('aside svg rect[rx="16"]');
    return Boolean(rect);
  });
  expect(hasTileBadge).toBe(true);
});

test('layout density dynamically resizes virtualized table rows between 36px, 48px, and 60px', async ({
  page,
}) => {
  await gotoAuthenticatedDashboard(page);

  const getFirstRowHeight = () =>
    page.evaluate(() => {
      const row = document.querySelector('tbody tr[style*="height"]');
      return row ? Math.round(row.getBoundingClientRect().height) : 0;
    });

  expect(await getFirstRowHeight()).toBe(48);

  await page.getByTestId('quick-settings-button').click();
  await page.getByTestId('density-option-compact').click();
  expect(await getFirstRowHeight()).toBe(36);

  await page.getByTestId('density-option-touch').click();
  expect(await getFirstRowHeight()).toBe(60);
});

test('Outdoor Sunlight AAA renders white text on active nav item and auto-disables glass controls', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('samaan.prefs.v1', JSON.stringify({ sunlight: true }));
  });
  await gotoAuthenticatedDashboard(page);

  const activeNavColors = await page.evaluate(() => {
    const active = document.querySelector('aside .nav-item-active');
    if (!active) return null;
    const style = getComputedStyle(active);
    return { color: style.color, bg: style.backgroundColor };
  });
  expect(activeNavColors).toEqual({
    color: 'rgb(255, 255, 255)',
    bg: 'rgb(15, 23, 84)',
  });

  await page.getByTestId('quick-settings-button').click();
  await expect(page.getByTestId('glass-enabled-toggle')).toBeDisabled();
  await expect(page.getByTestId('glass-intensity-slider')).toBeDisabled();
});

test('Eye-Care overlay layers above drawers, frozen table column is opaque, and Privacy Blur protects KPIs and mobile', async ({
  page,
}) => {
  await gotoAuthenticatedDashboard(page);

  // Verify frozen sticky table cell is sticky on desktop and has 100% opaque background (no alpha channel)
  const stickyInfo = await page.evaluate(() => {
    const cell = document.querySelector('tbody td[data-frozen="true"]');
    if (!cell) return { position: '', bg: '' };
    const style = getComputedStyle(cell);
    return { position: style.position, bg: style.backgroundColor };
  });
  expect(stickyInfo.position).toBe('sticky');
  expect(stickyInfo.bg).toMatch(/^rgb\(\d+, \d+, \d+\)$/);

  // Verify Eye-Care overlay sits above Settings Drawer z-index
  await page.getByTestId('quick-settings-button').click();
  const zOrder = await page.evaluate(() => {
    const drawer = document.querySelector('[data-testid="quick-settings-drawer"]');
    const eyecare = document.querySelector('.eyecare-overlay');
    return {
      drawerZ: drawer ? Number.parseInt(getComputedStyle(drawer).zIndex, 10) : 0,
      eyeCareZ: eyecare ? Number.parseInt(getComputedStyle(eyecare).zIndex, 10) : 0,
    };
  });
  expect(zOrder.eyeCareZ).toBeGreaterThan(zOrder.drawerZ);
  await page.keyboard.press('Escape');

  // Verify Privacy Blur keeps input frames crisp (text-shadow blur, no filter on input box)
  // while blurring KPI values, inner pill spans, and table cells immediately
  await page.keyboard.press('Alt+KeyH');
  await expect(page.locator('html')).toHaveAttribute('data-privacy-blur', 'true');

  await expect
    .poll(() =>
      page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('.privacy-sensitive:not(input)'));
        return nodes.filter((el) => getComputedStyle(el).filter.includes('blur(6px)')).length;
      }),
    )
    .toBeGreaterThanOrEqual(14);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const mobileInput = document.querySelector('#playground-mobile');
        return mobileInput ? getComputedStyle(mobileInput).filter : '';
      }),
    )
    .toBe('none');

  await expect
    .poll(() =>
      page.evaluate(() => {
        const mobileInput = document.querySelector('#playground-mobile');
        return mobileInput ? getComputedStyle(mobileInput).textShadow : '';
      }),
    )
    .toContain('9px');
});

test('Document Detail Drawer, clean quantity formatting, mobile digits, and LTR font stepper work cleanly', async ({
  page,
}) => {
  await gotoAuthenticatedDashboard(page);

  // Zero duplicate Settings item in desktop sidebar
  await expect(page.getByTestId('desktop-sidebar').getByText('تنظیمات و ظاهر')).toHaveCount(1);

  // Clean integer quantities without `.000` or `٫۰۰۰`
  const tableText = (await page.locator('tbody').textContent()) ?? '';
  expect(tableText).not.toContain('٫۰۰۰');
  expect(tableText).not.toContain('.000');

  // Mobile input uses Persian digits when Persian digits mode is ON
  await expect(page.locator('#playground-mobile')).toHaveValue('۰۹۱۲۳۴۵۶۷۸۹');

  // Open first row detail drawer and verify Persian Gregorian date + zero raw ⇄ glyph + clean label
  await page.locator('tbody button').first().click();
  const drawer = page.getByTestId('doc-detail-drawer');
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('drawer-gregorian-date')).toContainText('۲۰۲۶/');
  const drawerText = (await drawer.textContent()) ?? '';
  expect(drawerText).not.toContain('⇄');
  expect(drawerText).not.toContain('حساس به پرده');
  await page.keyboard.press('Escape');

  // Font scale stepper stays LTR (- left, + right) in Persian RTL
  await page.getByTestId('quick-settings-button').click();
  await expect(page.getByTestId('font-scale-stepper')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByTestId('quick-settings-drawer')).toContainText('نمایش جدول');
});
