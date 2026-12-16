import { expect, test } from '@playwright/test';
import { gotoAuthenticatedDashboard } from './helpers.js';

test.use({ viewport: { width: 390, height: 844 } });

test.describe('Mobile 390x844 Layout, Portaled Modals & Strict Registration Validation', () => {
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

  test('enforces zero horizontal overflow, full-width <main> (>=360px), and fixed bottom bar across Login, Register, Dashboard, and Admin in FA RTL & EN LTR', async ({
    page,
  }) => {
    // 1. Unauthenticated Login screen -> hash normalized to #/login + zero overflow in FA & EN
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/login');

    const assertZeroOverflow = async () => {
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
    };

    await assertZeroOverflow();
    await page.getByTestId('auth-tab-register').click();
    await expect(page.getByTestId('register-form')).toBeVisible();
    await assertZeroOverflow();

    // Switch Register & Login to EN LTR on mobile
    await page.getByTestId('auth-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await assertZeroOverflow();
    await page.getByTestId('auth-tab-login').click();
    await assertZeroOverflow();

    // Back to FA RTL and sign in
    await page.getByTestId('auth-lang-toggle').click();
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();
    await assertZeroOverflow();

    // 2. Verify <main> takes full width (>= 360px) and MobileBottomBar sits strictly at viewport bottom (height <= 88px)
    const layoutMetrics = await page.evaluate(() => {
      const main = document.querySelector('main');
      const bottomBar = document.querySelector('[data-testid="mobile-bottom-bar"]');
      const mainRect = main?.getBoundingClientRect();
      const barRect = bottomBar?.getBoundingClientRect();
      return {
        viewportHeight: window.innerHeight,
        mainWidth: mainRect?.width ?? 0,
        barInBody: bottomBar?.parentElement === document.body,
        barHeight: barRect?.height ?? 0,
        barBottom: barRect?.bottom ?? 0,
      };
    });

    expect(layoutMetrics.mainWidth).toBeGreaterThanOrEqual(360);
    expect(layoutMetrics.barInBody).toBe(true);
    expect(layoutMetrics.barHeight).toBeGreaterThan(40);
    expect(layoutMetrics.barHeight).toBeLessThanOrEqual(88);
    expect(Math.abs(layoutMetrics.barBottom - layoutMetrics.viewportHeight)).toBeLessThanOrEqual(2);

    // 3. Dashboard in EN LTR on mobile: zero overflow & full-width <main>
    await page.getByTestId('lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await assertZeroOverflow();
    const enMainWidth = await page.evaluate(
      () => document.querySelector('main')?.getBoundingClientRect().width ?? 0,
    );
    expect(enMainWidth).toBeGreaterThanOrEqual(360);

    // Switch back to FA RTL, open Admin Console via Mobile Drawer -> zero overflow across tabs
    await page.getByTestId('lang-toggle').click();
    await page.getByTestId('mobile-menu-button').click();
    await page.getByTestId('mobile-nav-drawer').getByTestId('nav-item-admin').click();
    await expect(page.getByTestId('admin-console-page')).toBeVisible();
    await assertZeroOverflow();
    await page.getByTestId('admin-tab-orgs').click();
    await expect(page.getByTestId('admin-orgs-tab')).toBeVisible();
    await assertZeroOverflow();
  });

  test('renders AppModal inside document.body portal covering full viewport without scrolling under TopBar', async ({
    page,
  }) => {
    await gotoAuthenticatedDashboard(page);
    await page.getByTestId('open-demo-modal').click();

    const modal = page.getByTestId('app-modal');
    await expect(modal).toBeVisible();

    const beforeScroll = await page.evaluate(() => {
      const dialog = document.querySelector('[data-testid="app-modal"]');
      const rect = dialog?.getBoundingClientRect();
      return {
        isDirectBodyChild: dialog?.parentElement === document.body,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
        top: rect?.top ?? -1,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
      };
    });

    expect(beforeScroll.isDirectBodyChild).toBe(true);
    expect(beforeScroll.width).toBeGreaterThanOrEqual(beforeScroll.viewportW - 2);
    expect(beforeScroll.height).toBeGreaterThanOrEqual(beforeScroll.viewportH - 2);
    expect(beforeScroll.top).toBe(0);

    // Scrolling the underlying <main> or wheel MUST NOT move the fixed modal under TopBar
    await page.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTop = 300;
    });
    const afterTop = await page.evaluate(
      () => document.querySelector('[data-testid="app-modal"]')?.getBoundingClientRect().top ?? -1,
    );
    expect(afterTop).toBe(0);
  });

  test('enforces strict field-by-field inline validation on Registration (Persian/Latin names, ASCII email, typo warning, 11-digit mobile cap)', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-tab-register').click();
    await expect(page.getByTestId('register-form')).toBeVisible();

    // 1. Latin text inside Persian Name -> inline Persian-only error; single Persian letter "ب" -> distinct too-short error
    await page.getByTestId('reg-name-fa').fill('dasdsds');
    await expect(page.getByTestId('reg-name-fa-error')).toContainText('حروف فارسی وارد کنید');
    await page.getByTestId('reg-name-fa').fill('ب');
    await expect(page.getByTestId('reg-name-fa-error')).toContainText('حداقل ۳ حرف فارسی');

    // 2. Persian text inside optional Latin Name -> inline error immediately
    await page.getByTestId('reg-name-en').fill('شسینشسینتشسب');
    await expect(page.getByTestId('reg-name-en-error')).toBeVisible();

    // 3. >11 digits in Mobile -> hard-capped at 11 digits & shows invalid start error
    await page.getByTestId('reg-mobile').fill('۴۵۸۵۸۴۴۴۴۴۴۴۴۴');
    await expect(page.getByTestId('reg-mobile')).toHaveValue('۴۵۸۵۸۴۴۴۴۴۴');
    await expect(page.getByTestId('reg-mobile-error')).toBeVisible();

    // 4. Non-ASCII Persian email -> strict ASCII email format error
    await page.getByTestId('reg-email').fill('15316516161@بزشیبدم.زخئ.COM');
    await expect(page.getByTestId('reg-email-error')).toBeVisible();

    // 4b. Unknown/fake domain (sadsd@gags.com) -> rejected inline; @gmail.com & @mapnagroup.com accepted
    await page.getByTestId('reg-email').fill('sadsd@gags.com');
    await expect(page.getByTestId('reg-email-error')).toContainText('@mapnagroup.com');
    await page.getByTestId('reg-email').fill('engineer@gmail.com');
    await expect(page.getByTestId('reg-email-error')).toHaveCount(0);
    await page.getByTestId('reg-email').fill('engineer@mapnagroup.com');
    await expect(page.getByTestId('reg-email-error')).toHaveCount(0);
    await expect(page.getByTestId('mapna-trusted-badge')).toBeVisible();

    // 5. Common domain typo -> helpful amber warning
    await page.getByTestId('reg-email').fill('engineer@gmial.com');
    await expect(page.getByTestId('email-typo-warning')).toContainText('gmail.com');

    // 6. Password >=10 chars with weak complexity MUST NOT claim "حداقل ۱۰ کاراکتر لازم است"
    await page.getByTestId('reg-password').fill('aaaaaaaaaa');
    await expect(page.getByTestId('password-strength-label')).not.toContainText('حداقل ۱۰ کاراکتر');

    // 7. Terms checkbox defaults to unchecked and opens Terms modal on link click
    await expect(page.getByTestId('reg-terms')).not.toBeChecked();

    // 8. Clicking Submit highlights ALL invalid fields inline (including Captcha & Terms) without generic vague banner
    await page.getByTestId('register-submit').click();
    await expect(page.getByTestId('reg-name-fa-error')).toBeVisible();
    await expect(page.getByTestId('reg-name-en-error')).toBeVisible();
    await expect(page.getByTestId('reg-mobile-error')).toBeVisible();
    await expect(page.getByTestId('reg-captcha-error')).toBeVisible();
    await expect(page.getByTestId('reg-terms-error')).toBeVisible();
    await expect(page.getByTestId('register-error')).toHaveCount(0);

    await page.getByTestId('open-terms-modal-btn').click();
    await expect(page.getByTestId('terms-policy-modal')).toBeVisible();
    await page.getByTestId('accept-terms-btn').click();
    await expect(page.getByTestId('terms-policy-modal')).toBeHidden();
    await expect(page.getByTestId('reg-terms')).toBeChecked();
  });

  test('mobile Quick Add (+) opens Quick Actions modal (NOT Appearance Settings), QR Scan shows toast, and first table column is not sticky on mobile', async ({
    page,
  }) => {
    await gotoAuthenticatedDashboard(page);

    // Sticky column MUST be disabled on narrow < 768px mobile viewport
    const mobileFrozenPos = await page.evaluate(() => {
      const cell = document.querySelector('tbody td[data-frozen="true"]');
      return cell ? getComputedStyle(cell).position : '';
    });
    expect(mobileFrozenPos).not.toBe('sticky');

    // Tapping "ثبت سریع" (+) opens Quick Actions modal, NOT Quick Settings drawer
    await page.getByTestId('mobile-quick-add-btn').click();
    await expect(page.getByTestId('quick-actions-modal')).toBeVisible();
    await expect(page.getByTestId('quick-settings-drawer')).toHaveCount(0);
    await expect(page.getByTestId('quick-action-admin')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('quick-actions-modal')).toBeHidden();

    // Tapping "اسکن QR" shows informative coming-soon toast
    await page.getByTestId('mobile-qr-scan-btn').click();
    await expect(page.getByTestId('mobile-qr-toast')).toContainText('اسکنر QR');
  });
});
