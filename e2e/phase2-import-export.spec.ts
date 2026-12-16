import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { collectExternalRequests } from './helpers.js';

function toLatin(text: string): string {
  return text.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

test.describe('Phase 2 E2E: Legacy Excel Import Wizard, Ledger, RBAC Masking, Export & PDF Matcher', () => {
  test('runs 3-stage synthetic import, EN LTR parity, issue resolution, ledger/MIV drawer, idempotent re-import, export & PDF matcher on desktop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const externalRequests = collectExternalRequests(page);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Open Legacy Excel & Import route from Desktop Sidebar
    const navImports = page.getByTestId('desktop-sidebar').getByTestId('nav-item-imports');
    await expect(navImports).toBeVisible();
    await navImports.click();
    await expect(page.getByTestId('legacy-import-page')).toBeVisible();

    // Stage 1: 1-click synthetic 4-sheet staging
    await page.getByTestId('import-stage-synthetic-btn').click();
    await expect(page.getByTestId('import-batch-summary')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-in_transit')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-general')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-detail')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-freight_liquidity')).toBeVisible();
    expect(toLatin((await page.getByTestId('summary-total-rows').textContent()) ?? '')).toContain(
      '9',
    );
    expect(
      toLatin((await page.getByTestId('summary-warning-count').textContent()) ?? ''),
    ).toContain('2');

    // EN LTR parity + zero Persian chars/digits + zero .font-mono + zero TUGA
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('.font-mono')).toHaveCount(0);
    const enText = await page.evaluate(() => document.body.textContent ?? '');
    expect(enText).not.toMatch(/[\u0600-\u06FF\u06F0-\u06F9]/);
    expect(enText).not.toMatch(/Level_[A-D]|\bTUGA\b/i);

    // Sunlight theme smoke toggle & restore, then back to FA RTL
    await page.getByTestId('sunlight-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-sunlight', 'on');
    await page.getByTestId('sunlight-toggle').click();
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // Stage 2: Review & resolve issues (1-click swap + inline override)
    await page.getByTestId('wizard-go-review-btn').click();
    await page.getByTestId('filter-severity-warning').click();
    await expect(page.getByTestId('issue-swap-btn')).toBeVisible();
    await page.getByTestId('issue-swap-btn').click();
    await expect(page.getByTestId('issue-swap-btn')).toHaveCount(0);

    await expect(page.getByTestId('issue-override-btn-DATE_IN_STATUS_COLUMN')).toBeVisible();
    await page.getByTestId('issue-override-btn-DATE_IN_STATUS_COLUMN').click();
    await expect(page.getByTestId('import-override-modal')).toBeVisible();
    await page.getByTestId('override-value-input').fill('NA');
    await page.getByTestId('override-submit-btn').click();
    await expect(page.getByTestId('import-override-modal')).toHaveCount(0);

    // Stage 3: Commit batch
    await page.getByTestId('review-continue-commit-btn').click();
    await page.getByTestId('import-commit-btn').click();
    await expect(page.getByTestId('import-commit-summary')).toBeVisible();
    expect(
      toLatin((await page.getByTestId('commit-inserted-count').textContent()) ?? ''),
    ).toContain('9');
    expect(
      Number.parseInt(
        toLatin((await page.getByTestId('commit-moves-count').textContent()) ?? '0'),
        10,
      ),
    ).toBeGreaterThan(0);

    // Explore committed records -> inspect ledger buckets & 4 split MIVs in Drawer
    await page.getByTestId('commit-view-records-btn').click();
    await expect(page.getByTestId('open-record-10SYN10AA001')).toBeVisible();
    await page.getByTestId('open-record-10SYN10AA001').click();
    await expect(page.getByTestId('record-detail-drawer')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-org_good')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-org_quarantine')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-contractor_good')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-site_installed_good')).toBeVisible();
    await expect(page.getByTestId('miv-child-issue')).toHaveCount(4);
    await expect(page.getByTestId('miv-child-return')).toHaveCount(1);
    await expect(page.getByTestId('drawer-miv-history')).toContainText('تجمیع‌شده از فایل قدیمی');
    await page.keyboard.press('Escape');

    // Trigger 4-sheet .xlsx download & verify real ZIP magic bytes (PK\x03\x04)
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-legacy-workbook-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^SAMAAN-NK-legacy-.*\.xlsx$/);
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    if (dlPath) {
      const bytes = readFileSync(dlPath);
      expect(bytes.length).toBeGreaterThan(1000);
      expect(bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    }

    // Re-stage & commit same synthetic dataset -> ZERO duplicates (idempotent upsert)
    await page.getByTestId('import-tab-wizard').click();
    await expect(page.getByTestId('import-stage-synthetic-btn')).toBeVisible();
    await page.getByTestId('import-stage-synthetic-btn').click();
    await expect(page.getByTestId('import-batch-summary')).toContainText('بارگذاری‌شده');
    await page.getByTestId('wizard-go-commit-btn').click();
    await expect(page.getByTestId('import-commit-btn')).toBeEnabled();
    await page.getByTestId('import-commit-btn').click();
    await expect(page.getByTestId('import-commit-summary')).toBeVisible();
    expect(
      toLatin((await page.getByTestId('commit-inserted-count').textContent()) ?? '').trim(),
    ).toBe('0');
    expect(
      Number.parseInt(
        toLatin((await page.getByTestId('commit-unchanged-count').textContent()) ?? '0'),
        10,
      ),
    ).toBeGreaterThan(0);

    // Bulk PDF Auto-Matcher simulation & link persistence
    await page.getByTestId('import-tab-pdfMatcher').click();
    await page.getByTestId('pdf-simulate-btn').click();
    await expect(page.getByTestId('pdf-candidate-matched')).toHaveCount(4);
    await expect(page.getByTestId('pdf-candidate-unmatched')).toHaveCount(1);
    await page.getByTestId('pdf-save-links-btn').click();
    await expect(page.getByTestId('pdf-saved-links-list')).toContainText('MAP-NK-003.pdf');

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('enforces RBAC Option 2 financial masking for Storekeeper while Owner sees freight & liquidity amounts', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const externalRequests = collectExternalRequests(page);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    // Seed synthetic data as Owner
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await page.getByTestId('desktop-sidebar').getByTestId('nav-item-imports').click();
    await expect(page.getByTestId('import-stage-synthetic-btn')).toBeVisible();
    await page.getByTestId('import-stage-synthetic-btn').click();
    await expect(page.getByTestId('wizard-go-commit-btn')).toBeVisible();
    await page.getByTestId('wizard-go-commit-btn').click();
    await expect(page.getByTestId('import-commit-btn')).toBeEnabled();
    await page.getByTestId('import-commit-btn').click();
    await expect(page.getByTestId('commit-view-records-btn')).toBeVisible();
    await page.getByTestId('commit-view-records-btn').click();

    // Owner sees Freight Liquidity tab & raw IRR figures
    await expect(page.getByTestId('records-sheet-tab-freight_liquidity')).toBeVisible();
    await page.getByTestId('records-sheet-tab-freight_liquidity').click();
    await expect(page.getByTestId('legacy-import-page')).toContainText('LIQ-SYN-002');
    const ownerLiqText = toLatin(
      (await page.getByTestId('legacy-import-page').textContent()) ?? '',
    );
    expect(ownerLiqText.replace(/[٬,]/g, '')).toContain('100000000');

    // Switch to Storekeeper (رضا کریمی)
    await page.getByTestId('account-menu-button').click();
    await page.getByTestId('account-logout-button').click();
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    await page.getByTestId('quick-demo-storekeeper-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    await page.getByTestId('desktop-sidebar').getByTestId('nav-item-imports').click();
    await expect(page.getByTestId('legacy-import-page')).toBeVisible();

    // Freight Liquidity tab hidden, redacted badge shown
    await expect(page.getByTestId('records-sheet-tab-freight_liquidity')).toHaveCount(0);
    await expect(page.getByTestId('financial-redacted-badge')).toBeVisible();

    // In-Transit & General monetary freight columns strictly masked
    await page.getByTestId('records-sheet-tab-in_transit').click();
    await expect(page.getByTestId('legacy-import-page')).toContainText('SYN-PL-025');
    await expect(page.getByTestId('legacy-import-page')).toContainText('محدودشده');
    const storeTransitText = toLatin(
      (await page.getByTestId('legacy-import-page').textContent()) ?? '',
    ).replace(/[٬,]/g, '');
    expect(storeTransitText).not.toContain('88000000');
    expect(storeTransitText).not.toContain('45000000');

    await page.getByTestId('records-sheet-tab-general').click();
    await expect(page.getByTestId('legacy-import-page')).toContainText('MAP-NK-003');
    await expect(page.getByTestId('legacy-import-page')).toContainText('محدودشده');
    const storeGenText = toLatin(
      (await page.getByTestId('legacy-import-page').textContent()) ?? '',
    ).replace(/[٬,]/g, '');
    expect(storeGenText).not.toContain('88000000');

    // Storekeeper export downloads redacted workbook
    const redDlPromise = page.waitForEvent('download');
    await page.getByTestId('export-legacy-workbook-btn').click();
    const redDl = await redDlPromise;
    expect(redDl.suggestedFilename()).toMatch(/^SAMAAN-NK-legacy-.*-redacted\.xlsx$/);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('renders cleanly with zero horizontal overflow on Mobile 390x844', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const externalRequests = collectExternalRequests(page);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('mobile-menu-button')).toBeVisible();

    await page.getByTestId('mobile-menu-button').click();
    await expect(page.getByTestId('mobile-nav-drawer')).toBeVisible();
    await page.getByTestId('mobile-nav-drawer').getByTestId('nav-item-imports').click();
    await expect(page.getByTestId('legacy-import-page')).toBeVisible();

    const checkNoOverflow = async () => {
      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(dims.scrollWidth).toBeLessThanOrEqual(dims.innerWidth + 2);
    };

    await checkNoOverflow();
    await page.getByTestId('import-stage-synthetic-btn').click();
    await expect(page.getByTestId('import-batch-summary')).toBeVisible();
    await checkNoOverflow();

    await page.getByTestId('wizard-go-review-btn').click();
    await expect(page.getByTestId('filter-severity-all')).toBeVisible();
    await checkNoOverflow();

    await page.getByTestId('import-tab-records').click();
    await expect(page.getByTestId('records-sheet-tab-detail')).toBeVisible();
    await checkNoOverflow();

    await page.getByTestId('import-tab-pdfMatcher').click();
    await expect(page.getByTestId('pdf-simulate-btn')).toBeVisible();
    await checkNoOverflow();

    await expect(page.locator('.font-mono')).toHaveCount(0);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
