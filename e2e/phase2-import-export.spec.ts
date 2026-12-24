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
    test.setTimeout(60_000);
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

    // Demo Mode TopBar search placeholder fits cleanly inside global-search-input at 1366px without mid-word clipping
    const measureSearchFit = async () => {
      await page.evaluate(() => document.fonts.ready);
      const fit = await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>(
          '[data-testid="global-search-input"]',
        );
        const header = document.querySelector<HTMLElement>('[data-testid="top-bar"]');
        if (!input || !header) return null;
        const cs = getComputedStyle(input);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const textWidth = ctx.measureText(input.placeholder).width;
        const inputRect = input.getBoundingClientRect();
        const borderLeft = Number.parseFloat(cs.borderLeftWidth) || 0;
        const borderRight = Number.parseFloat(cs.borderRightWidth) || 0;
        const padLeft = Number.parseFloat(cs.paddingLeft) || 0;
        const padRight = Number.parseFloat(cs.paddingRight) || 0;
        const availWidth = inputRect.width - borderLeft - borderRight - padLeft - padRight;
        return {
          textWidth,
          availWidth,
          inputRectWidth: inputRect.width,
          clientWidth: input.clientWidth,
          borderLeft,
          borderRight,
          padLeft,
          padRight,
          wrapperWidth: input.parentElement?.getBoundingClientRect().width ?? 0,
          headerScrollW: header.scrollWidth,
          headerClientW: header.clientWidth,
          placeholder: input.placeholder,
        };
      });
      expect(fit).not.toBeNull();
      const diag = JSON.stringify(fit);
      expect(
        Math.abs((fit?.inputRectWidth ?? 0) - (fit?.wrapperWidth ?? 999)),
        diag,
      ).toBeLessThanOrEqual(2);
      expect(fit?.headerScrollW ?? 9999, diag).toBeLessThanOrEqual((fit?.headerClientW ?? 0) + 2);
      expect(fit?.textWidth ?? 999, diag).toBeLessThanOrEqual((fit?.availWidth ?? 0) + 2);
    };

    await expect(page.getByTestId('global-search-input')).toHaveAttribute(
      'placeholder',
      'جستجوی کد، تگ، KKS...',
    );
    await measureSearchFit();

    // Sidebar footer reflects latest implemented phase (Phase 4)
    await expect(page.getByTestId('desktop-sidebar')).toContainText(
      'فاز ۴ – کنترل، مغایرت، خرید و همگام‌سازی',
    );

    // Open Legacy Excel & Import route from Desktop Sidebar
    const navImports = page.getByTestId('desktop-sidebar').getByTestId('nav-item-imports');
    await expect(navImports).toBeVisible();
    await navImports.click();
    await expect(page.getByTestId('legacy-import-page')).toBeVisible();

    // Profiles & Aliases tab: non-empty seeded default profile and unit aliases (1 -> GAS1, 2 -> GAS2)
    await page.getByTestId('import-tab-profiles').click();
    await expect(page.getByTestId('legacy-import-page')).toContainText(
      'پیش‌فرض استاندارد مپنا (۲۰، ۳۲، ۵۲ و ۸ ستون)',
    );
    await expect(page.getByTestId('legacy-import-page')).toContainText('GAS1');
    await expect(page.getByTestId('legacy-import-page')).toContainText('GAS2');
    await page.getByTestId('import-tab-wizard').click();

    // Stage 1: Demo Mode warns clearly on user real Excel upload and refuses silent synthetic staging
    await page.getByTestId('import-file-input').setInputFiles({
      name: '001-real-check.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from('PK\x03\x04'),
    });
    await expect(page.getByTestId('demo-real-file-notice')).toBeVisible();
    await expect(page.getByTestId('import-stage-selected-btn')).toBeDisabled();
    await expect(page.getByTestId('import-batch-summary')).toHaveCount(0);

    // Stage 1: 1-click synthetic 4-sheet staging
    await page.getByTestId('import-stage-synthetic-btn').click();
    await expect(page.getByTestId('import-batch-summary')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-in_transit')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-general')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-detail')).toBeVisible();
    await expect(page.getByTestId('sheet-summary-freight_liquidity')).toBeVisible();
    expect(toLatin((await page.getByTestId('summary-total-rows').textContent()) ?? '')).toContain(
      '10',
    );
    expect(
      toLatin((await page.getByTestId('summary-warning-count').textContent()) ?? ''),
    ).toContain('2');

    // Single non-duplicate default mapping profile & zero raw technical tokens in Persian Stage 1
    await expect(page.locator('#import-profile-select option')).toHaveCount(1);
    const stage1FaText = (await page.getByTestId('legacy-import-page').textContent()) ?? '';
    expect(stage1FaText).not.toMatch(
      /legacy_row_hash|custom_fields|SWAPPED_PLATE_WAYBILL|legacy_aggregated/,
    );
    await expect(page.getByTestId('demo-real-file-notice')).toHaveCount(0);
    expect(stage1FaText).toContain('تفکیک بر اساس شیت');
    expect(stage1FaText).not.toContain('جمع مقادیر برابر کارت‌های بالا');
    const batchOptionText =
      (await page.locator('#import-batch-select option:not([value=""])').first().textContent()) ??
      '';
    expect(batchOptionText).toContain('\u2066samaan-syn');
    expect(batchOptionText).toContain('\u200F·\u200F');
    await expect(page.getByTestId('sheet-summary-in_transit')).toContainText('خطا:');
    await expect(page.getByTestId('sheet-summary-in_transit')).toContainText('هشدار:');

    // EN LTR parity + zero Persian chars/digits + zero .font-mono + zero TUGA
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByTestId('global-search-input')).toHaveAttribute(
      'placeholder',
      'Search code, tag, KKS...',
    );
    await measureSearchFit();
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

    // Stage 2: Review & resolve issues (1-click swap + inline override) — zero raw issue codes or raw IN_TRANSIT in Persian mode
    await page.getByTestId('wizard-go-review-btn').click();
    await expect(page.getByTestId('issue-item-SWAPPED_PLATE_WAYBILL')).toBeVisible();
    await expect(page.getByTestId('issue-item-TRACKING_CODE_NORMALIZED').first()).toBeVisible();

    // Spaced tracking code "SYN- PL - 024" MUST stay strictly left-to-right (SYN visually left of 024) in message & raw value
    const trackingBidi = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="issue-item-TRACKING_CODE_NORMALIZED"]');
      if (!card) return null;
      const measurePair = (root: Element | null) => {
        if (!root) return null;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const val = node.textContent ?? '';
          const synIdx = val.indexOf('SYN');
          const endIdx = val.indexOf('024');
          if (synIdx >= 0 && endIdx > synIdx) {
            const r1 = document.createRange();
            r1.setStart(node, synIdx);
            r1.setEnd(node, synIdx + 3);
            const r2 = document.createRange();
            r2.setStart(node, endIdx);
            r2.setEnd(node, endIdx + 3);
            return {
              synLeft: r1.getBoundingClientRect().left,
              endLeft: r2.getBoundingClientRect().left,
            };
          }
          node = walker.nextNode();
        }
        return null;
      };
      return {
        msg: measurePair(card.querySelector('p')),
        raw: measurePair(card.querySelector('[data-testid="issue-raw-value"]')),
      };
    });
    expect(trackingBidi?.msg).not.toBeNull();
    expect(trackingBidi?.raw).not.toBeNull();
    expect(trackingBidi?.msg?.synLeft ?? 9999).toBeLessThan(trackingBidi?.msg?.endLeft ?? 0);
    expect(trackingBidi?.raw?.synLeft ?? 9999).toBeLessThan(trackingBidi?.raw?.endLeft ?? 0);

    // Multi-date & replacement detection cards visible with info_normalized tone (zero false duplicate warning on replacement row)
    await expect(page.getByTestId('issue-item-MULTI_DATE_PRESERVED')).toBeVisible();
    await expect(page.getByTestId('issue-item-MULTI_DATE_PRESERVED')).toContainText(
      'پاک‌سازی خودکار',
    );
    const multiDateLayout = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="issue-item-MULTI_DATE_PRESERVED"]');
      if (!card) return null;
      const bdi = Array.from(card.querySelectorAll('bdi')).find(
        (el) =>
          (el.textContent ?? '').includes('2023-08-30') &&
          (el.textContent ?? '').includes('2023-08-31'),
      );
      let left30 = -1;
      let left31 = -1;
      if (bdi) {
        const walker = document.createTreeWalker(bdi, NodeFilter.SHOW_TEXT);
        const node = walker.nextNode();
        const val = node?.textContent ?? '';
        const i30 = val.indexOf('2023-08-30');
        const i31 = val.indexOf('2023-08-31');
        if (node && i30 >= 0 && i31 > i30) {
          const r30 = document.createRange();
          r30.setStart(node, i30);
          r30.setEnd(node, i30 + 10);
          const r31 = document.createRange();
          r31.setStart(node, i31);
          r31.setEnd(node, i31 + 10);
          left30 = r30.getBoundingClientRect().left;
          left31 = r31.getBoundingClientRect().left;
        }
      }
      const rawEl = card.querySelector('[data-testid="issue-raw-value"]');
      const normEl = card.querySelector('[data-testid="issue-normalized-value"]');
      return {
        bdiDir: bdi?.getAttribute('dir') ?? null,
        left30,
        left31,
        rawText: rawEl?.textContent ?? '',
        normText: normEl?.textContent ?? '',
        rawDisplay: rawEl ? getComputedStyle(rawEl).display : '',
        normDisplay: normEl ? getComputedStyle(normEl).display : '',
        rawH: rawEl?.getBoundingClientRect().height ?? 999,
        normH: normEl?.getBoundingClientRect().height ?? 999,
      };
    });
    expect(multiDateLayout?.bdiDir).toBe('ltr');
    expect(multiDateLayout?.left30 ?? 9999).toBeLessThan(multiDateLayout?.left31 ?? 0);
    expect(multiDateLayout?.rawText).toContain('، ');
    expect(multiDateLayout?.rawText).not.toContain('\n');
    expect(multiDateLayout?.normText).not.toContain('\n');
    expect(multiDateLayout?.rawDisplay).not.toContain('flex');
    expect(multiDateLayout?.normDisplay).not.toContain('flex');
    expect(multiDateLayout?.rawH ?? 999).toBeLessThan(28);
    expect(multiDateLayout?.normH ?? 999).toBeLessThan(28);

    const replacementCard = page.getByTestId('issue-item-REPLACEMENT_ROW_DETECTED');
    await expect(replacementCard).toBeVisible();
    await expect(replacementCard).toContainText('پاک‌سازی خودکار');
    await expect(replacementCard.locator('..')).not.toContainText('کاملاً تکراری');
    const replRawText = (await replacementCard.getByTestId('issue-raw-value').textContent()) ?? '';
    expect(replRawText).toContain('SYN-PL-030 · PKG-03 · 001 · 10SYN30CP003');
    expect(replRawText).not.toContain('|');

    // Geometric LTR check on ISO Gregorian date inside TWO_DIGIT_JALALI Persian card
    const isoDateBidi = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="issue-item-TWO_DIGIT_JALALI"]');
      if (!card) return null;
      const bdi = Array.from(card.querySelectorAll('bdi')).find((el) =>
        (el.textContent ?? '').includes('2025-01-01'),
      );
      if (!bdi) return null;
      const walker = document.createTreeWalker(bdi, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      const val = node?.textContent ?? '';
      const idx = val.indexOf('2025-01-01');
      if (!node || idx < 0) return null;
      const rYear = document.createRange();
      rYear.setStart(node, idx);
      rYear.setEnd(node, idx + 4);
      const rMonth = document.createRange();
      rMonth.setStart(node, idx + 5);
      rMonth.setEnd(node, idx + 7);
      const rDay = document.createRange();
      rDay.setStart(node, idx + 8);
      rDay.setEnd(node, idx + 10);
      return {
        dir: getComputedStyle(bdi).direction,
        yearLeft: rYear.getBoundingClientRect().left,
        monthLeft: rMonth.getBoundingClientRect().left,
        dayLeft: rDay.getBoundingClientRect().left,
      };
    });
    expect(isoDateBidi).not.toBeNull();
    expect(isoDateBidi?.dir).toBe('ltr');
    expect(isoDateBidi?.yearLeft ?? 9999).toBeLessThan(isoDateBidi?.monthLeft ?? 0);
    expect(isoDateBidi?.monthLeft ?? 9999).toBeLessThan(isoDateBidi?.dayLeft ?? 0);

    // Filter Stage 2 rows by issueCode dropdown, then reset
    await page.getByTestId('review-issue-code-select').selectOption('MULTI_DATE_PRESERVED');
    await expect(page.getByTestId('issue-item-MULTI_DATE_PRESERVED')).toBeVisible();
    await expect(page.getByTestId('issue-item-REPLACEMENT_ROW_DETECTED')).toHaveCount(0);
    await page.getByTestId('review-issue-code-select').selectOption('');
    await expect(page.getByTestId('issue-item-SWAPPED_PLATE_WAYBILL')).toBeVisible();

    const reviewAllFaText = (await page.getByTestId('legacy-import-page').textContent()) ?? '';
    expect(reviewAllFaText).not.toMatch(
      /SWAPPED_PLATE_WAYBILL|DATE_IN_STATUS_COLUMN|UOM_NORMALIZED|legacy_aggregated|\bIN_TRANSIT\b/,
    );
    // Single issue card badge is singular "هشدار" (not plural "هشدارها")
    const swapIssueCardText =
      (await page.getByTestId('issue-item-SWAPPED_PLATE_WAYBILL').textContent()) ?? '';
    expect(swapIssueCardText).toContain('هشدار');
    expect(swapIssueCardText).not.toContain('هشدارها');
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

    // Stage 3: Commit batch (verify Back label & zero raw DB tokens in Persian mode)
    await page.getByTestId('review-continue-commit-btn').click();
    const stage3FaText = (await page.getByTestId('legacy-import-page').textContent()) ?? '';
    expect(stage3FaText).toContain('بازگشت به بررسی ردیف‌ها');
    expect(stage3FaText).not.toMatch(/legacy_row_hash|stock_moves|\(Commit\)/);
    await page.getByTestId('import-commit-btn').click();
    await expect(page.getByTestId('import-commit-summary')).toBeVisible();
    expect(
      toLatin((await page.getByTestId('commit-inserted-count').textContent()) ?? ''),
    ).toContain('10');
    expect(
      Number.parseInt(
        toLatin((await page.getByTestId('commit-moves-count').textContent()) ?? '0'),
        10,
      ),
    ).toBeGreaterThan(0);

    // Explore committed records -> verify zero overflow & zero adjacent-column clipping on 1366px desktop across all 4 tabs
    await page.getByTestId('commit-view-records-btn').click();
    const assertActionBtnUnclipped = async (btnTestId: string) => {
      const btn = page.getByTestId(btnTestId);
      await expect(btn).toBeVisible();
      const boxCheck = await page.evaluate((tid) => {
        const b = document.querySelector(`[data-testid="${tid}"]`);
        const container = b?.closest('[data-testid="data-table-section"]');
        const scroller = container?.querySelector('.samaan-scroll-contain');
        const frozenTh = container?.querySelector('th[data-frozen-end="true"]');
        const prevTh = frozenTh?.previousElementSibling;
        if (!b || !container || !scroller) return null;
        const br = b.getBoundingClientRect();
        const cr = container.getBoundingClientRect();
        const fr = frozenTh?.getBoundingClientRect();
        const pr = prevTh?.getBoundingClientRect();
        return {
          insideLeft: br.left >= cr.left - 1,
          insideRight: br.right <= cr.right + 1,
          width: br.width,
          noScrollOverflow: scroller.scrollWidth <= scroller.clientWidth + 2,
          noAdjOverlap: Boolean(!fr || !pr || pr.left >= fr.right - 1),
        };
      }, btnTestId);
      expect(boxCheck?.insideLeft).toBe(true);
      expect(boxCheck?.insideRight).toBe(true);
      expect(boxCheck?.width ?? 0).toBeGreaterThanOrEqual(80);
      expect(boxCheck?.noScrollOverflow).toBe(true);
      expect(boxCheck?.noAdjOverlap).toBe(true);
    };

    await assertActionBtnUnclipped('open-record-10SYN10AA001');
    await expect(page.getByTestId('table-rows-pill')).toContainText('۴');
    await page.getByTestId('open-record-10SYN10AA001').click();
    await expect(page.getByTestId('record-detail-drawer')).toBeVisible();
    await expect(page.getByTestId('drawer-detail-dates')).toContainText('۱۴۰۲/۰۶/۰۸');
    await expect(page.getByTestId('drawer-detail-dates')).toContainText('۱۴۰۲/۰۶/۰۹');
    await expect(page.getByTestId('ledger-bucket-org_good')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-org_quarantine')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-contractor_good')).toBeVisible();
    await expect(page.getByTestId('ledger-bucket-site_installed_good')).toBeVisible();
    await expect(page.getByTestId('miv-child-issue')).toHaveCount(4);
    await expect(page.getByTestId('miv-child-return')).toHaveCount(1);
    await expect(page.getByTestId('drawer-miv-history')).toContainText('تجمیع‌شده از فایل قدیمی');
    const detailDrawerText = (await page.getByTestId('record-detail-drawer').textContent()) ?? '';
    expect(detailDrawerText).toContain('یادداشت زون');
    expect(detailDrawerText).not.toContain('custom_fields');
    expect(detailDrawerText).not.toContain('stock_moves');
    // Total KPI card spans full 2-column width inside ledger balances grid
    const totalW = (await page.getByTestId('ledger-bucket-total').boundingBox())?.width ?? 0;
    const goodW = (await page.getByTestId('ledger-bucket-org_good').boundingBox())?.width ?? 0;
    expect(totalW).toBeGreaterThan(goodW * 1.8);
    // Undated SMR row hides stray trailing dash span
    expect(await page.getByTestId('miv-child-return').locator('span.tabular-nums').count()).toBe(0);
    await page.keyboard.press('Escape');

    // In-Transit: localized status (no raw IN_TRANSIT), unclipped details button & populated primary detail drawer
    await page.getByTestId('records-sheet-tab-in_transit').click();
    await assertActionBtnUnclipped('open-record-in_transit-SYN-PL-024');
    const transitPageText = (await page.getByTestId('legacy-import-page').textContent()) ?? '';
    expect(transitPageText).not.toContain('IN_TRANSIT');
    await page.getByTestId('open-record-in_transit-SYN-PL-024').click();
    await expect(page.getByTestId('drawer-primary-fields')).toBeVisible();
    const transitDrawerText = (await page.getByTestId('record-detail-drawer').textContent()) ?? '';
    expect(transitDrawerText).toContain('RN-SYN-1001');
    expect(transitDrawerText).toContain('Synthetic Vendor Alpha');
    expect(transitDrawerText).toContain('WB-9000101');
    expect(transitDrawerText).toContain('در راه');
    expect(transitDrawerText).toContain('ریال');
    expect(transitDrawerText).not.toContain('45000000');
    await page.keyboard.press('Escape');

    // General: unclipped details button, untruncated LTR English supplier & populated primary detail drawer with formatted freight
    await page.getByTestId('records-sheet-tab-general').click();
    await assertActionBtnUnclipped('open-record-general-HC-SYN-001');
    const supplierFit = await page.evaluate(() => {
      const el = Array.from(document.querySelectorAll('tbody span[dir="ltr"]')).find((n) =>
        n.textContent?.includes('Synthetic Vendor Alpha'),
      );
      if (!el) return null;
      return {
        dir: el.getAttribute('dir'),
        untruncated: el.scrollWidth <= el.clientWidth + 1,
      };
    });
    expect(supplierFit).toEqual({ dir: 'ltr', untruncated: true });
    await page.getByTestId('open-record-general-HC-SYN-001').click();
    await expect(page.getByTestId('drawer-primary-fields')).toBeVisible();
    const generalDrawerText = (await page.getByTestId('record-detail-drawer').textContent()) ?? '';
    expect(generalDrawerText).toContain('HC-SYN-001');
    expect(generalDrawerText).toContain('Synthetic Vendor Alpha');
    expect(generalDrawerText).toContain('کیلوگرم');
    expect(generalDrawerText).toContain('میلی‌متر');
    expect(generalDrawerText).toContain('ریال');
    expect(generalDrawerText).not.toContain('45000000');
    await page.keyboard.press('Escape');

    // Freight Liquidity: unclipped details button, single-line currency cell & CodePill shipment refs
    await page.getByTestId('records-sheet-tab-freight_liquidity').click();
    await assertActionBtnUnclipped('open-record-liquidity-LIQ-SYN-001');
    const moneyWrapOk = await page.evaluate(() => {
      const span = Array.from(document.querySelectorAll('tbody td span')).find(
        (n) => n.textContent?.includes('۱۰۰') && n.textContent?.includes('ریال'),
      );
      if (!span) return false;
      return span.getBoundingClientRect().height < 28;
    });
    expect(moneyWrapOk).toBe(true);

    await page.getByTestId('records-sheet-tab-detail').click();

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
    await page.getByTestId('wizard-go-review-btn').click();
    await expect(page.getByTestId('bulk-accept-warnings-btn')).toBeEnabled();
    await page.getByTestId('bulk-accept-warnings-btn').click();
    await expect(page.getByTestId('bulk-resolve-modal')).toBeVisible();
    await page.getByTestId('bulk-resolve-confirm-btn').click();
    await expect(page.getByTestId('bulk-resolve-modal')).toHaveCount(0);
    await expect(page.getByTestId('bulk-resolve-notice')).toBeVisible();
    await expect(page.getByTestId('bulk-accept-warnings-btn')).toBeDisabled();
    await page.getByTestId('review-continue-commit-btn').click();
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

    // Post-commit Stage 1 must open clean without committed batch; History opens Archive View explicitly
    await page.getByTestId('commit-stage-another-btn').click();
    await expect(page.getByTestId('import-batch-summary')).toHaveCount(0);
    await expect(page.getByTestId('wizard-archive-banner')).toHaveCount(0);

    await page.getByTestId('import-tab-history').click();
    await expect(page.getByTestId('history-open-batch-btn').first()).toBeVisible();
    await page.getByTestId('history-open-batch-btn').first().click();

    await expect(page.getByTestId('wizard-archive-banner')).toBeVisible();
    const committedStage1 = page.getByTestId('import-batch-summary');
    await expect(committedStage1).toBeVisible();
    await expect(committedStage1).toContainText('هشدار ثبت‌شده');
    await expect(committedStage1).not.toContainText('هشدار باز');
    await expect(page.getByTestId('wizard-go-commit-btn')).toContainText('مشاهده خلاصه ثبت نهایی');
    const stage1CommitClass =
      (await page.getByTestId('wizard-go-commit-btn').getAttribute('class')) ?? '';
    expect(stage1CommitClass).not.toContain('bg-accent');

    await page.getByTestId('wizard-go-review-btn').click();
    await expect(page.getByTestId('review-continue-commit-btn')).toContainText(
      'مشاهده خلاصه ثبت نهایی',
    );
    const stage2CommitClass =
      (await page.getByTestId('review-continue-commit-btn').getAttribute('class')) ?? '';
    expect(stage2CommitClass).not.toContain('bg-accent');
    await expect(page.getByTestId('review-view-records-btn')).toBeVisible();

    await page.getByTestId('wizard-stage-upload').click();
    await expect(page.getByTestId('wizard-archive-banner')).toBeVisible();
    await page.getByTestId('wizard-start-new-upload-btn').click();
    await expect(page.getByTestId('wizard-archive-banner')).toHaveCount(0);
    await expect(page.getByTestId('import-batch-summary')).toHaveCount(0);

    // Bulk PDF Auto-Matcher simulation, link persistence, disabled completed state, doc-type badge & delete
    await page.getByTestId('import-tab-pdfMatcher').click();
    await page.getByTestId('pdf-simulate-btn').click();
    await expect(page.getByTestId('pdf-candidate-matched')).toHaveCount(4);
    await expect(page.getByTestId('pdf-candidate-unmatched')).toHaveCount(1);
    await page.getByTestId('pdf-save-links-btn').click();
    await expect(page.getByTestId('pdf-save-links-btn')).toBeDisabled();
    await expect(page.getByTestId('pdf-save-links-btn')).toContainText('پیوست‌ها متصل شدند ✓');
    await expect(page.getByTestId('pdf-saved-links-list')).toContainText('MAP-NK-003.pdf');
    await expect(page.getByTestId('pdf-saved-links-list')).toContainText('صورتجلسه ورود (AN)');
    await page.getByTestId('pdf-delete-link-MAP-NK-003.pdf').click();
    await expect(page.getByTestId('pdf-saved-links-list')).not.toContainText('MAP-NK-003.pdf');

    // Owner clears active project import data from History tab -> clean empty state + success notice
    await page.getByTestId('import-tab-history').click();
    await expect(page.getByTestId('clear-import-data-btn')).toBeVisible();
    await page.getByTestId('clear-import-data-btn').click();
    await expect(page.getByTestId('clear-import-data-modal')).toBeVisible();
    await page.getByTestId('clear-import-data-confirm-btn').click();
    await expect(page.getByTestId('clear-import-data-modal')).toHaveCount(0);
    await expect(page.getByTestId('clear-import-data-notice')).toBeVisible();
    await expect(page.getByTestId('history-batch-card')).toHaveCount(0);

    // Clickable Demo Mode pill shows static preview feedback cleanly with zero errors
    await page.getByTestId('demo-mode-retry-btn').click();
    await expect(page.getByTestId('demo-mode-retry-feedback')).toBeVisible();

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

    // Owner-only import reset button is strictly hidden for Storekeeper
    await page.getByTestId('import-tab-history').click();
    await expect(page.getByTestId('clear-import-data-btn')).toHaveCount(0);
    await page.getByTestId('import-tab-records').click();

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
    await page.getByTestId('pdf-simulate-btn').click();
    await expect(page.getByTestId('pdf-candidates-list')).toContainText('کیلوبایت');
    await checkNoOverflow();

    // History tab on mobile 390x844: full readable filename (no ellipsis truncation into ....xlsx) + labeled counts
    await page.getByTestId('import-tab-history').click();
    const histFilename = page.getByTestId('history-batch-filename').first();
    await expect(histFilename).toBeVisible();
    const histMetrics = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="history-batch-filename"]');
      if (!el) return null;
      const style = getComputedStyle(el);
      return {
        text: el.textContent?.trim() ?? '',
        textOverflow: style.textOverflow,
        overflowX: style.overflowX,
        scrollW: el.scrollWidth,
        clientW: el.clientWidth,
      };
    });
    expect(histMetrics?.text).toContain('samaan-synthetic-4sheet-demo.xlsx');
    expect(histMetrics?.textOverflow).not.toBe('ellipsis');
    expect((histMetrics?.scrollW ?? 0) - (histMetrics?.clientW ?? 0)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('history-batch-card').first()).toContainText('خطا:');
    await expect(page.getByTestId('history-batch-card').first()).toContainText('هشدار:');
    await checkNoOverflow();

    // AppModal backdrop covers full viewport strictly above TopBar & MobileBottomBar on mobile 390x844
    await page.getByTestId('mobile-quick-add-btn').click();
    await expect(page.getByTestId('quick-actions-modal')).toBeVisible();
    const modalLayer = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="quick-actions-modal"]');
      const backdrop = document.querySelector('[data-testid="quick-actions-modal-backdrop"]');
      const topBar = document.querySelector('[data-testid="top-bar"]');
      const bottomBar = document.querySelector('[data-testid="mobile-bottom-bar"]');
      const bRect = backdrop?.getBoundingClientRect();
      const topHit = document.elementFromPoint(195, 16);
      const bottomHit = document.elementFromPoint(195, window.innerHeight - 16);
      return {
        dialogZ: dialog ? Number.parseInt(getComputedStyle(dialog).zIndex, 10) : 0,
        topBarZ: topBar ? Number.parseInt(getComputedStyle(topBar).zIndex, 10) || 0 : 0,
        bottomBarZ: bottomBar ? Number.parseInt(getComputedStyle(bottomBar).zIndex, 10) || 0 : 0,
        coversW: (bRect?.width ?? 0) >= window.innerWidth - 2,
        coversH: (bRect?.height ?? 0) >= window.innerHeight - 2,
        topCovered: Boolean(dialog && topHit && dialog.contains(topHit)),
        bottomCovered: Boolean(dialog && bottomHit && dialog.contains(bottomHit)),
      };
    });
    expect(modalLayer.dialogZ).toBeGreaterThanOrEqual(120);
    expect(modalLayer.dialogZ).toBeGreaterThan(modalLayer.topBarZ);
    expect(modalLayer.dialogZ).toBeGreaterThan(modalLayer.bottomBarZ);
    expect(modalLayer.coversW).toBe(true);
    expect(modalLayer.coversH).toBe(true);
    expect(modalLayer.topCovered).toBe(true);
    expect(modalLayer.bottomCovered).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('quick-actions-modal')).toBeHidden();

    await expect(page.locator('.font-mono')).toHaveCount(0);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
