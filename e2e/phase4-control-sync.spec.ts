import { expect, test } from '@playwright/test';
import { collectExternalRequests, gotoAuthenticatedDashboard } from './helpers.js';

const FORBIDDEN_RAW_TOKENS = [
  'STORAGE_CLASS_MISMATCH',
  'INSUFFICIENT_STOCK',
  'FORBIDDEN_PERMISSION',
  'CROSS_TENANT_ACCESS_DENIED',
  'quarantine_release',
  'quarantine_writeoff',
  'stock_count_adjust',
  'requires_deputy_pm_approval',
];

const PERSIAN_CHAR_OR_DIGIT_RE = /[\u0600-\u06FF\u06F0-\u06F9]/;

test.describe('Phase 4 — Control, Discrepancies, Inventory Count, Procurement & Sync E2E', () => {
  test('Discrepancies hub: MER disposition, DAOR 15-day alert & insurance notice, Unidentified FQP02/03-03, and partial Resupply receipt', async ({
    page,
  }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    // Phase 4 footer
    await expect(page.getByText('فاز ۴ – کنترل، مغایرت، خرید و همگام‌سازی')).toBeVisible();

    // Navigate to Discrepancies hub
    await page.getByTestId('nav-item-discrepancies').click();
    await expect(page.getByTestId('discrepancies-page')).toBeVisible();

    // Verify unified AppTabs and explicit Action column header
    await expect(page.getByTestId('discrepancies-page').getByRole('tablist')).toBeVisible();
    await expect(
      page.getByTestId('discrepancies-page').locator('th', { hasText: 'عملیات' }).first(),
    ).toBeVisible();

    // 15-day DAOR insurance alert banner is visible
    await expect(page.getByTestId('daor-insurance-alert-banner')).toBeVisible();

    // Open MER-NK-0001 and release quarantine line to good stock
    await page.getByTestId('open-mer-MER-NK-0001').click();
    await expect(page.getByTestId('mer-detail-drawer')).toBeVisible();
    await page.getByTestId('mer-disposition-select').selectOption('release_to_good');
    await page.getByTestId('mer-resolve-btn').click();
    await expect(page.getByTestId('control-toast')).toBeVisible();

    // Verify Lot Ledger drawer renders localized Phase 4 move label
    await page.getByTestId('open-lot-ledger-btn').first().click();
    await expect(page.getByTestId('lot-ledger-drawer')).toBeVisible();
    await expect(page.getByTestId('ledger-moves-list')).toContainText('آزادسازی از قرنطینه');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // DAOR tab: record formal insurance notification
    await page.getByTestId('disc-tab-daor').click();
    await expect(page.getByTestId('daor-insurance-badge-DAOR-NK-0001')).toContainText(
      'روز تا پایان مهلت بیمه',
    );
    await page.getByTestId('open-daor-DAOR-NK-0001').click();
    await expect(page.getByTestId('daor-detail-drawer')).toBeVisible();
    await page.getByTestId('daor-notify-insurance-btn').click();
    await expect(
      page.getByTestId('daor-detail-drawer').getByTestId('daor-insurance-badge-DAOR-NK-0001'),
    ).toContainText('اعلام به بیمه ثبت شد');
    await page.keyboard.press('Escape');

    // MNF & Unidentified tab: create FQP02/03-03 item
    await page.getByTestId('disc-tab-mnfUnid').click();
    await page.getByTestId('new-unidentified-btn').click();
    await expect(page.getByTestId('unidentified-create-modal')).toBeVisible();
    await page.getByTestId('unidentified-desc-input').fill('E2E Synthetic Unlabeled Flange Box');
    await page.getByTestId('save-unidentified-btn').click();
    await expect(page.getByTestId('discrepancies-page')).toContainText(
      'E2E Synthetic Unlabeled Flange Box',
    );

    // REP & Resupply tab: record partial receipt (2 of 4)
    await page.getByTestId('disc-tab-repResupply').click();
    await page.getByTestId('resupply-receipt-btn-REP-NK-0001').click();
    await expect(page.getByTestId('resupply-receipt-modal')).toBeVisible();
    await page.getByTestId('resupply-receipt-qty-input').fill('2');
    await page.getByTestId('confirm-resupply-receipt-btn').click();
    await expect(page.getByTestId('resupply-progress-REP-NK-0001')).toContainText('۲ از ۴');

    // Zero raw tokens & zero external origins
    const bodyText = (await page.locator('body').textContent()) ?? '';
    for (const token of FORBIDDEN_RAW_TOKENS) {
      expect(bodyText, `Raw token leaked: ${token}`).not.toContain(token);
    }
    expect(external).toEqual([]);
  });

  test('Inventory Control hub: MD1 STORAGE_CLASS_MISMATCH 409 + supervisor override and Stock Count approval', async ({
    page,
  }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    await page.getByTestId('nav-item-inventory').click();
    await expect(page.getByTestId('inventory-control-page')).toBeVisible();
    await expect(page.getByTestId('inventory-control-page').getByRole('tablist')).toBeVisible();
    await expect(
      page.getByTestId('inventory-control-page').locator('th', { hasText: 'عملیات' }).first(),
    ).toBeVisible();

    // Open Create Location Move modal — Class D lot SYN-PL-305 -> Class A location YD1-N1
    await page.getByTestId('new-locmove-btn').click();
    await expect(page.getByTestId('locmove-create-modal')).toBeVisible();
    await page.getByTestId('locmove-target-select').selectOption('YD1-N1');
    await expect(page.getByTestId('locmove-mismatch-warning')).toBeVisible();

    // Submit WITHOUT override reason -> triggers localized 409 STORAGE_CLASS_MISMATCH alert
    await page.getByTestId('submit-locmove-btn').click();
    await expect(page.getByTestId('locmove-error-alert')).toBeVisible();
    await expect(page.getByTestId('locmove-error-alert')).toContainText('مغایرت کلاس انبارش مپنا');
    await expect(page.getByTestId('locmove-error-alert')).not.toContainText(
      'STORAGE_CLASS_MISMATCH',
    );

    // Fill override justification (Owner has stock_count.approve) -> succeeds
    await page
      .getByTestId('locmove-override-reason-input')
      .fill('Temporary staging approved by warehouse owner');
    await page.getByTestId('submit-locmove-btn').click();
    await expect(page.getByTestId('control-toast')).toBeVisible();

    // Open newly created move LMV-NK-0002 and post to ledger
    await page.getByTestId('open-locmove-LMV-NK-0002').click();
    await expect(page.getByTestId('locmove-detail-drawer')).toBeVisible();
    await page.getByTestId('locmove-post-btn').click();
    await expect(page.getByTestId('control-toast')).toBeVisible();
    await page.getByTestId('open-lot-ledger-btn').first().click();
    await expect(page.getByTestId('ledger-moves-list')).toContainText('جابه‌جایی لوکیشن');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Stock Count tab: approve SC-NK-0001 and verify stock_count_adjust localized label
    await page.getByTestId('inv-tab-stockCount').click();
    await page.getByTestId('open-stockcount-SC-NK-0001').click();
    await expect(page.getByTestId('stockcount-detail-drawer')).toBeVisible();
    await page.getByTestId('stockcount-approve-btn').click();
    await expect(page.getByTestId('control-toast')).toBeVisible();
    await page.getByTestId('open-lot-ledger-btn').first().click();
    await expect(page.getByTestId('ledger-moves-list')).toContainText('تعدیل انبارگردانی');

    expect(external).toEqual([]);
  });

  test('Procurement & Option 2 RBAC financial masking + Privacy Blur Alt+H', async ({ page }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    // Owner sees Liquidity nav item, PR ceiling alert & Rial figures
    await expect(page.getByTestId('nav-item-liquidity')).toBeVisible();
    await page.getByTestId('nav-item-purchase-request').click();
    await expect(page.getByTestId('procurement-page')).toBeVisible();
    await expect(page.getByTestId('procurement-page').getByRole('tablist')).toBeVisible();
    await expect(
      page.getByTestId('procurement-page').locator('th', { hasText: 'عملیات' }).first(),
    ).toBeVisible();
    await expect(page.getByTestId('pr-ceiling-badge')).toBeVisible();
    await expect(page.getByTestId('procurement-page')).toContainText('MD1EX-FQW15/01-05');
    await expect(page.getByTestId('procurement-page')).toContainText('ریال');

    // Privacy blur Alt+H activates cleanly
    await page.keyboard.press('Alt+h');
    await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
    await expect(page.locator('html')).toHaveAttribute('data-privacy-blur', 'true');
    await page.keyboard.press('Alt+h');
    await expect(page.locator('html')).not.toHaveAttribute('data-privacy-blur', 'true');

    // Owner opens Liquidity tab
    await page.getByTestId('proc-tab-liquidity').click();
    await expect(page.getByTestId('liquidity-tab-panel')).toBeVisible();

    // Switch session to Storekeeper (رضا کریمی) via localStorage reset + quick demo login
    await page.evaluate(() => {
      window.localStorage.removeItem('samaan.demo.session.v1');
    });
    await page.reload();
    await page.getByTestId('quick-demo-storekeeper-login').click();
    await expect(page.getByTestId('desktop-sidebar')).toBeVisible();

    // Storekeeper MUST NOT see Liquidity nav item or tab, and PR financials are redacted
    await expect(page.getByTestId('nav-item-liquidity')).toHaveCount(0);
    await page.getByTestId('nav-item-purchase-request').click();
    await expect(page.getByTestId('procurement-page')).toBeVisible();
    await expect(page.getByTestId('procurement-page').getByRole('tablist')).toBeVisible();
    await expect(
      page.getByTestId('procurement-page').locator('th', { hasText: 'عملیات' }).first(),
    ).toBeVisible();
    await expect(page.getByTestId('proc-tab-liquidity')).toHaveCount(0);
    await expect(page.getByTestId('pr-financials-redacted-badge')).toBeVisible();
    await expect(page.getByTestId('procurement-page')).not.toContainText('۶۴۰٬۰۰۰٬۰۰۰');

    expect(external).toEqual([]);
  });

  test('Offline Sync Center drawer: pull changes & idempotent command batch flush', async ({
    page,
  }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    await page.getByTestId('sync-center-button').click();
    await expect(page.getByTestId('sync-center-drawer')).toBeVisible();

    await page.getByTestId('sync-pull-btn').click();
    await expect(page.getByTestId('sync-changes-list')).toBeVisible();
    const initialChangesCount = await page.getByTestId('sync-changes-list').locator('li').count();
    expect(initialChangesCount).toBeGreaterThanOrEqual(1);

    await page.getByTestId('sync-enqueue-test-btn').click();
    await page.getByTestId('sync-flush-btn').click();
    await expect(page.getByTestId('sync-receipts-list')).toContainText('اعمال شد');
    await expect(page.getByTestId('sync-receipts-list')).toContainText('UNID-');
    // Auto-pull after flush preserves prior changes AND includes the newly applied change
    await expect(page.getByTestId('sync-changes-list').locator('li')).toHaveCount(
      initialChangesCount + 1,
    );

    // Replay same batch -> duplicate idempotency receipt
    await page.getByTestId('sync-replay-btn').click();
    await expect(page.getByTestId('sync-receipts-list')).toContainText('تکراری');

    expect(external).toEqual([]);
  });

  test('OPI modal empty expiry default, QuickLock heavy privacy veil, and zero English seed leaks in FA mode', async ({
    page,
  }) => {
    const external = collectExternalRequests(page);
    await gotoAuthenticatedDashboard(page);

    // Heavy Quick-Lock privacy backdrop
    await page.getByTestId('quick-lock-button').click();
    await expect(page.getByTestId('quick-lock-backdrop')).toBeVisible();
    const backdropCls = (await page.getByTestId('quick-lock-backdrop').getAttribute('class')) ?? '';
    expect(backdropCls).toContain('backdrop-blur-2xl');
    await page.getByTestId('pin-key-1').click();
    await page.getByTestId('pin-key-2').click();
    await page.getByTestId('pin-key-3').click();
    await page.getByTestId('pin-key-4').click();
    await expect(page.getByTestId('quick-lock-backdrop')).toBeHidden();

    // OPI modal opens with empty optional expiryDate and zero English seed leaks in FA UI
    await page.getByTestId('nav-item-opi').click();
    await expect(page.getByTestId('operations-page')).toBeVisible();
    await page.getByTestId('new-opi-btn').click();
    await expect(page.getByTestId('opi-create-modal')).toBeVisible();
    await expect(page.getByTestId('opi-expiry-input')).toHaveValue('');
    await page.keyboard.press('Escape');

    // Lot ledger drawer & overview check for zero English seed notes/UOM in FA mode
    await page.getByTestId('ops-tab-overview').click();
    const opsText = (await page.locator('main').textContent()) ?? '';
    expect(opsText).not.toContain('Awaiting OPI inspection');
    expect(opsText).not.toContain('Synthetic');
    expect(opsText).not.toContain('PCS');

    expect(external).toEqual([]);
  });

  test('Mobile 390x844 overflow, FA zero-leak, EN LTR zero-Persian check', async ({ page }) => {
    const external = collectExternalRequests(page);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoAuthenticatedDashboard(page);

    for (const hash of ['#/discrepancies', '#/inventory-control', '#/procurement']) {
      await page.evaluate((h) => {
        window.location.hash = h;
      }, hash);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `Horizontal overflow on ${hash}`).toBeLessThanOrEqual(1);
      const text = (await page.locator('body').textContent()) ?? '';
      for (const token of FORBIDDEN_RAW_TOKENS) {
        expect(text, `Raw token ${token} leaked on ${hash}`).not.toContain(token);
      }
    }

    // Open Sync Center drawer on mobile
    await page.getByTestId('sync-center-button').click();
    await expect(page.getByTestId('sync-center-drawer')).toBeVisible();
    await page.keyboard.press('Escape');

    // Switch to EN LTR and verify zero Persian chars/digits on Phase 4 page
    await page.getByTestId('lang-toggle').click();
    await page.waitForTimeout(200);
    const enMainText = (await page.locator('main').textContent()) ?? '';
    expect(PERSIAN_CHAR_OR_DIGIT_RE.test(enMainText)).toBe(false);

    expect(consoleErrors).toEqual([]);
    expect(external).toEqual([]);
  });
});
