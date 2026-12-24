import { expect, test } from '@playwright/test';
import { collectExternalRequests, gotoAuthenticatedDashboard } from './helpers.js';

const FORBIDDEN_RAW_TOKENS = [
  'INSUFFICIENT_STOCK',
  'SPARE_PART_RINGFENCED',
  'CANNOT_REVERSE_CONSUMED_DOWNSTREAM',
  'CROSS_TENANT_ACCESS_DENIED',
  'site_installed',
  'partially_issued',
  'partially_returned',
  'fully_issued',
];

const PERSIAN_CHAR_OR_DIGIT_RE = /[\u0600-\u06FF\u06F0-\u06F9]/;

test.describe('Phase 3 — Live Warehouse Operations E2E', () => {
  test('full end-to-end warehouse lifecycle (Guard -> AN -> OPI -> GCV -> Partial MIV -> SMR -> BMR -> Lot Ledger)', async ({
    page,
  }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    // 1. Sidebar footer updated to Phase 4
    await expect(page.getByText('فاز ۴ – کنترل، مغایرت، خرید و همگام‌سازی')).toBeVisible();

    // 2. Navigate to Live Operations & check 15-day OPI aging alert
    await page.getByTestId('nav-item-operations').click();
    await expect(page.getByTestId('operations-page')).toBeVisible();
    await expect(page.getByTestId('ops-overview-tab')).toBeVisible();
    await expect(page.getByTestId('ops-aging-alerts-panel')).toBeVisible();
    await expect(page.getByTestId('ops-aging-alerts-panel')).toContainText('هشدار ۱۵ روزه');

    // 3. Guard Pre-Entry -> Convert to AN (qty=10)
    await page.getByTestId('ops-tab-guardTemp').click();
    await expect(page.getByTestId('ops-guard-temp-tab')).toBeVisible();
    await page.getByTestId('convert-guard-GPE-NK-0001').click();
    await expect(page.getByTestId('guard-convert-modal')).toBeVisible();
    await page.getByTestId('convert-desc-input').fill('E2E Synthetic Control Valve');
    await page.getByTestId('convert-qty-input').fill('10');
    await page.getByTestId('confirm-convert-guard-btn').click();
    await expect(page.getByTestId('ops-arrival-opi-tab')).toBeVisible();
    await expect(page.getByTestId('ops-toast')).toContainText('AN-');

    // 4. Open newly converted draft AN and Post it
    await page.getByRole('button', { name: 'مشاهده' }).first().click();
    await expect(page.getByTestId('an-detail-drawer')).toBeVisible();
    if (await page.getByTestId('an-post-btn').isVisible()) {
      await page.getByTestId('an-post-btn').click();
      await expect(page.getByTestId('ops-toast')).toContainText('دفترکل');
    }
    await page.keyboard.press('Escape');

    // 5. Switch to OPI sub-tab, create OPI splitting 8 good + 2 quarantine, and Post it
    await page.getByTestId('ops-subtab-opi').click();
    await page.getByTestId('new-opi-btn').click();
    await expect(page.getByTestId('opi-create-modal')).toBeVisible();
    const opiSelect = page.getByTestId('opi-lot-select');
    const opiOption = opiSelect.locator('option', { hasText: 'E2E Synthetic Control Valve' });
    await expect(opiOption).toHaveCount(1);
    const opiVal = await opiOption.getAttribute('value');
    if (opiVal) await opiSelect.selectOption(opiVal);
    await page.getByTestId('opi-good-input').fill('8');
    await page.getByTestId('opi-quar-input').fill('2');
    await page.getByTestId('submit-opi-create-btn').click();
    await expect(page.getByTestId('opi-detail-drawer')).toBeVisible();
    await page.getByTestId('opi-post-btn').click();
    await expect(page.getByTestId('ops-toast')).toContainText('OPI');
    await page.keyboard.press('Escape');

    // 6. GCV transfer (6 good -> contractor) and Post it
    await page.getByTestId('ops-tab-gcv').click();
    await expect(page.getByTestId('ops-gcv-tab')).toBeVisible();
    await page.getByTestId('new-gcv-btn').click();
    await expect(page.getByTestId('gcv-create-modal')).toBeVisible();
    await page.getByTestId('gcv-contractor-input').fill('E2E Contractor Alpha');
    const gcvSelect = page.getByTestId('gcv-lot-select');
    const gcvOption = gcvSelect.locator('option', { hasText: 'E2E Synthetic Control Valve' });
    await expect(gcvOption).toHaveCount(1);
    const gcvVal = await gcvOption.getAttribute('value');
    if (gcvVal) await gcvSelect.selectOption(gcvVal);
    await page.getByTestId('gcv-qty-input').fill('6');
    await page.getByTestId('submit-gcv-create-btn').click();
    await expect(page.getByTestId('gcv-detail-drawer')).toBeVisible();
    await page.getByTestId('gcv-post-btn').click();
    await expect(page.getByTestId('ops-toast')).toContainText('GCV');
    await page.keyboard.press('Escape');

    // 7. Partial MIV (6 requested -> stage 1 issue 3 -> stage 2 issue 3)
    await page.getByTestId('ops-tab-miv').click();
    await expect(page.getByTestId('ops-miv-tab')).toBeVisible();
    await page.getByTestId('new-miv-btn').click();
    await expect(page.getByTestId('miv-create-modal')).toBeVisible();
    await page.getByTestId('miv-requester-input').fill('Site Lead Engineer');
    await page.getByTestId('miv-contractor-input').fill('E2E Contractor Alpha');
    const mivSelect = page.getByTestId('miv-lot-select');
    const mivOption = mivSelect.locator('option', { hasText: 'E2E Synthetic Control Valve' });
    await expect(mivOption).toHaveCount(1);
    const mivVal = await mivOption.getAttribute('value');
    if (mivVal) await mivSelect.selectOption(mivVal);
    await page.getByTestId('miv-qty-input').fill('6');
    await page.getByTestId('submit-miv-create-btn').click();
    await expect(page.getByTestId('miv-detail-drawer')).toBeVisible();

    // Stage 1: issue 3 -> partially_issued
    await page.getByTestId('miv-issue-qty-1').fill('3');
    await page.getByTestId('miv-issue-receiver-input').fill('Site Foreman 1');
    await page.getByTestId('submit-miv-issue-btn').click();
    await expect(page.getByTestId('miv-drawer-status')).toContainText('تحویل مرحله‌ای');

    // Stage 2: issue remaining 3 -> fully_issued
    await page.getByTestId('miv-fill-all-btn').click();
    await page.getByTestId('submit-miv-issue-btn').click();
    await expect(page.getByTestId('miv-drawer-status')).toContainText('تحویل کامل');
    await page.keyboard.press('Escape');

    // 8. SMR return (2 good) and Post it
    await page.getByTestId('ops-tab-smrBmr').click();
    await expect(page.getByTestId('ops-smr-bmr-tab')).toBeVisible();
    await page.getByTestId('new-smr-btn').click();
    await expect(page.getByTestId('smr-create-modal')).toBeVisible();
    const smrSelect = page.getByTestId('smr-lot-select');
    const smrOption = smrSelect.locator('option', { hasText: 'E2E Synthetic Control Valve' });
    await expect(smrOption).toHaveCount(1);
    const smrVal = await smrOption.getAttribute('value');
    if (smrVal) await smrSelect.selectOption(smrVal);
    await page.getByTestId('smr-qty-input').fill('2');
    await page.getByTestId('submit-smr-create-btn').click();
    await expect(page.getByTestId('smr-detail-drawer')).toBeVisible();
    await page.getByTestId('smr-post-btn').click();
    await expect(page.getByTestId('ops-toast')).toContainText('بازحواله');
    await page.keyboard.press('Escape');

    // 9. BMR snapshot + Lot Ledger drawer
    await page.getByTestId('ops-subtab-bmr').click();
    await page.getByTestId('new-bmr-btn').click();
    await expect(page.getByTestId('bmr-save-modal')).toBeVisible();
    await page.getByTestId('bmr-title-input').fill('E2E Reconciliation Snapshot');
    await page.getByTestId('submit-bmr-save-btn').click();
    await expect(page.getByTestId('ops-toast')).toContainText('BMR-');

    // Open Lot Ledger Drawer on first row
    await page.getByRole('button', { name: 'خط زمانی دفترکل لات' }).first().click();
    await expect(page.getByTestId('lot-ledger-drawer')).toBeVisible();
    await expect(page.getByTestId('ledger-moves-list')).toBeVisible();

    expect(external).toEqual([]);
  });

  test('temporary entry creation, partial exit, and full close lifecycle', async ({ page }) => {
    await gotoAuthenticatedDashboard(page);
    await page.getByTestId('nav-item-operations').click();
    await page.getByTestId('ops-tab-guardTemp').click();
    await page.getByTestId('ops-subtab-temp').click();

    await page.getByTestId('new-temp-btn').click();
    await expect(page.getByTestId('temp-create-modal')).toBeVisible();
    await page.getByTestId('temp-party-input').fill('Synthetic Tool Rental Co');
    await page.getByTestId('temp-line-desc-0').fill('Hydraulic Calibration Pump');
    await page.getByTestId('temp-line-qty-0').fill('4');
    await page.getByTestId('submit-temp-create-btn').click();
    await expect(page.getByTestId('temp-create-modal')).toBeHidden();

    // Open newly created entry (first row)
    await page.getByRole('button', { name: 'مشاهده' }).first().click();
    await expect(page.getByTestId('temp-detail-drawer')).toBeVisible();

    // Partial exit of 1
    await page.getByTestId('temp-exit-qty-1').fill('1');
    await page.getByTestId('submit-temp-exit-btn').click();
    await expect(page.getByTestId('temp-drawer-status')).toContainText('خروج جزئی');

    // Full remaining exit
    await page.getByTestId('temp-fill-all-btn').click();
    await page.getByTestId('submit-temp-exit-btn').click();
    await expect(page.getByTestId('temp-drawer-status')).toContainText('بسته‌شده');
  });

  test('spare-part ring-fence warning, zero raw tokens in FA UI, and zero Persian chars in EN LTR', async ({
    page,
  }) => {
    await gotoAuthenticatedDashboard(page);
    await page.getByTestId('nav-item-operations').click();
    await page.getByTestId('ops-tab-miv').click();

    // Verify 5-year spare-part ring-fence notice appears when selecting seeded spare lot
    await page.getByTestId('new-miv-btn').click();
    await page.getByTestId('miv-owner-select').selectOption('org');
    const lotSelect = page.getByTestId('miv-lot-select');
    const spareOption = lotSelect.locator('option', {
      hasText: 'High-Pressure Turbine Seal Kit',
    });
    await expect(spareOption).toHaveCount(1);
    const spareVal = await spareOption.getAttribute('value');
    expect(spareVal).toBeTruthy();
    if (spareVal) await lotSelect.selectOption(spareVal);
    await expect(page.getByTestId('miv-spare-warning')).toBeVisible();

    // Attempt immediate spare-part issue without a written reason -> localized FA error, never raw code
    await page.getByTestId('miv-requester-input').fill('Site Mechanic');
    await page.getByTestId('miv-qty-input').fill('1');
    await page.getByTestId('miv-create-modal').locator('input[type="checkbox"]').check();
    await page.getByTestId('submit-miv-create-btn').click();
    const modalAlert = page.getByTestId('miv-create-modal').getByRole('alert');
    await expect(modalAlert).toContainText('یدکی ۵ ساله');
    const modalText = (await page.getByTestId('miv-create-modal').textContent()) ?? '';
    expect(modalText).not.toContain('SPARE_PART_RINGFENCED');
    await page.keyboard.press('Escape');

    // Check zero raw backend tokens leaked into Persian UI text
    const faBody = (await page.locator('main').textContent()) ?? '';
    for (const token of FORBIDDEN_RAW_TOKENS) {
      expect(faBody).not.toContain(token);
    }

    // Switch to EN LTR and verify zero Persian chars/digits inside Operations main content
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    const enMain = (await page.locator('main').textContent()) ?? '';
    expect(PERSIAN_CHAR_OR_DIGIT_RE.test(enMain)).toBe(false);
  });

  test('mobile 390x844 quick actions open Phase 3 modal inside document.body portal with zero overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    await page.getByTestId('mobile-quick-add-btn').click();
    await expect(page.getByTestId('quick-actions-modal')).toBeVisible();
    await page.getByTestId('quick-action-ops-an').click();

    await expect(page.getByTestId('operations-page')).toBeVisible();
    const modal = page.getByTestId('an-create-modal');
    await expect(modal).toBeVisible();

    const metrics = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="an-create-modal"]');
      return {
        isBodyChild: dialog?.parentElement === document.body,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    expect(metrics.isBodyChild).toBe(true);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);

    await page.keyboard.press('Escape');
    const pageOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(pageOverflow.scrollWidth).toBeLessThanOrEqual(pageOverflow.innerWidth + 2);
    expect(external).toEqual([]);
  });
});
