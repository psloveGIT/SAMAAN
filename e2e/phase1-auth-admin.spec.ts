import { expect, test } from '@playwright/test';
import { collectExternalRequests } from './helpers.js';

function solveCaptchaQuestion(questionEn: string): string {
  const m = /(\d+)\s*\+\s*(\d+)/.exec(questionEn);
  if (!m?.[1] || !m[2]) {
    throw new Error(`Cannot parse captcha question: ${questionEn}`);
  }
  return String(Number.parseInt(m[1], 10) + Number.parseInt(m[2], 10));
}

test.describe('Phase 1 E2E: Auth, Registration/OTP, 4-Digit PIN Lock, Tenancy & Super Admin', () => {
  test('renders Login in FA RTL & EN LTR with MD1 · NK order, dynamic Register title, zero external origins, and 1-click Demo Owner login', async ({
    page,
  }) => {
    const externalRequests = collectExternalRequests(page);
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('.font-mono')).toHaveCount(0);

    // Login MUST reject Persian/non-ASCII email immediately inline before hitting server
    await page.getByTestId('login-identifier').fill('بشسی@یبشسب.زخئ');
    await expect(page.getByTestId('login-identifier-error')).toBeVisible();
    await page.getByTestId('login-identifier').fill('sadsd@gags.com');
    await page.getByTestId('login-identifier').blur();
    await expect(page.getByTestId('login-identifier-error')).toBeVisible();
    await page.getByTestId('login-identifier').fill('');

    // Org · Project pill MUST be MD1 · NK (never NK · MD1)
    await expect(page.getByTestId('auth-screen')).toContainText('MD1 · NK');
    await expect(page.getByTestId('auth-card-title')).toHaveText('ورود به سامانه سمان');

    // Dynamic Register tab title
    await page.getByTestId('auth-tab-register').click();
    await expect(page.getByTestId('auth-card-title')).toHaveText('ثبت‌نام در سامانه سمان');
    await page.getByTestId('auth-tab-login').click();
    await expect(page.getByTestId('auth-card-title')).toHaveText('ورود به سامانه سمان');

    // Switch Login screen to pure EN LTR -> verify zero Persian chars leak & concise demo label
    await page.getByTestId('auth-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByTestId('auth-card-title')).toHaveText('Sign In to SAMAAN');
    await page.getByTestId('auth-tab-register').click();
    await expect(page.getByTestId('auth-card-title')).toHaveText('Create SAMAAN Account');
    await page.getByTestId('auth-tab-login').click();

    const enLoginText = await page.evaluate(() => document.body.textContent ?? '');
    expect(enLoginText).not.toMatch(/[\u0600-\u06FF\u06F0-\u06F9]/);

    // Switch back to FA RTL and sign in as Demo Super Admin
    await page.getByTestId('auth-lang-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');

    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();
    await expect(page.getByTestId('project-switcher-button')).toContainText('NK');
    await expect(page.getByTestId('project-switcher-button')).toContainText('نیروگاه نکا');
    await expect(page.getByTestId('account-menu-button')).toContainText('آرش ذوقی');

    // ZERO TUGA / Level_A-D references anywhere in rendered Dashboard DOM or Detail Drawer
    const dashText = await page.evaluate(() => document.body.textContent ?? '');
    expect(dashText).not.toMatch(/Level_[A-D]|توگا|\bTUGA\b/i);
    await page.locator('tbody button').first().click();
    await expect(page.getByTestId('doc-detail-drawer')).toBeVisible();
    const drawerText = (await page.getByTestId('doc-detail-drawer').textContent()) ?? '';
    expect(drawerText).toContain('کلاس انبارش مپنا (MD1)');
    expect(drawerText).not.toMatch(/Level_[A-D]|توگا|\bTUGA\b/i);
    await page.keyboard.press('Escape');

    // Verify clean /#/dashboard reload produces zero console errors too
    await page.goto('/#/dashboard', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Promoted Admin nav item MUST be visible in desktop sidebar without scrolling
    await expect(page.getByTestId('nav-item-admin')).toBeInViewport();

    // Top-bar Search input MUST NOT be crushed on desktop
    const searchBox = await page.getByTestId('global-search-input').boundingBox();
    expect(searchBox?.width ?? 0).toBeGreaterThanOrEqual(180);

    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('validates single disposable email error, @mapnagroup.com badge, confirm password toggle, mobile normalization, and OTP -> Pending Approval', async ({
    page,
  }) => {
    const externalRequests = collectExternalRequests(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('auth-tab-register').click();
    await expect(page.getByTestId('register-form')).toBeVisible();

    // Agreed clean label: "شماره همراه" (not "شماره همراه ایرانی")
    await expect(page.getByTestId('register-form')).not.toContainText('شماره همراه ایرانی');
    await expect(page.getByTestId('register-form')).toContainText('شماره همراه');

    // 1. Disposable email rejected live with STRICTLY ONE error message (never duplicated!)
    await page.getByTestId('reg-email').fill('test@mailinator.com');
    await expect(page.getByTestId('disposable-email-error')).toHaveCount(1);
    await expect(page.getByTestId('disposable-email-error')).toBeVisible();
    const formText = (await page.getByTestId('register-form').textContent()) ?? '';
    const occurrences = formText.match(/ایمیل‌های موقت/g)?.length ?? 0;
    expect(occurrences).toBe(1);
    await expect(page.getByTestId('register-submit')).toBeDisabled();

    // 2. Corporate @mapnagroup.com email activates golden badge
    await page.getByTestId('reg-email').fill('ali.engineer@mapnagroup.com');
    await expect(page.getByTestId('mapna-trusted-badge')).toBeVisible();
    await expect(page.getByTestId('disposable-email-error')).toHaveCount(0);

    // 3. Fill name, Persian-digit Iranian mobile, strong password + confirm toggle & local math captcha
    await page.getByTestId('reg-name-fa').fill('علی مهندس آزمایشی');
    await page.getByTestId('reg-mobile').fill('۰۹۱۹-۴۴۴-۵۵۶۶');
    await page.getByTestId('reg-mobile').blur();
    await expect(page.getByTestId('reg-mobile')).toHaveValue('۰۹۱۹۴۴۴۵۵۶۶');

    await page.getByTestId('reg-password').fill('NekaPlant#1405!');
    await page.getByTestId('reg-password-confirm').fill('NekaPlant#1405!');
    await expect(page.getByTestId('reg-password-confirm')).toHaveAttribute('type', 'password');
    await page.getByTestId('toggle-reg-password-confirm').click();
    await expect(page.getByTestId('reg-password-confirm')).toHaveAttribute('type', 'text');
    await page.getByTestId('toggle-reg-password-confirm').click();
    await expect(page.getByTestId('reg-password-confirm')).toHaveAttribute('type', 'password');

    const questionEn = await page.getByTestId('captcha-question').getAttribute('data-question-en');
    expect(questionEn).toBeTruthy();
    await page.getByTestId('reg-captcha-answer').fill(solveCaptchaQuestion(questionEn ?? ''));

    // Terms checkbox MUST start unchecked; opening policy link -> accept button checks it cleanly
    await expect(page.getByTestId('reg-terms')).not.toBeChecked();
    await page.getByTestId('open-terms-modal-btn').click();
    await expect(page.getByTestId('terms-policy-modal')).toBeVisible();
    await page.getByTestId('accept-terms-btn').click();
    await expect(page.getByTestId('terms-policy-modal')).toBeHidden();
    await expect(page.getByTestId('reg-terms')).toBeChecked();

    await page.getByTestId('register-submit').click();

    // 4. 6-Digit OTP Verification Step
    await expect(page.getByTestId('register-otp-step')).toBeVisible();
    const devHintText = (await page.getByTestId('dev-otp-hint').textContent()) ?? '';
    const codeMatch = /\d{6}/.exec(devHintText);
    expect(codeMatch).toBeTruthy();
    const otpCode = codeMatch?.[0] ?? '';

    for (let i = 0; i < 6; i += 1) {
      await page.getByTestId(`otp-digit-${i}`).fill(otpCode[i] ?? '');
    }
    await page.getByTestId('otp-verify-submit').click();

    // 5. Pending Approval Confirmation Screen
    await expect(page.getByTestId('registration-pending-view')).toBeVisible();
    await expect(page.getByTestId('registration-pending-view')).toContainText(
      'حساب شما در انتظار تأیید مدیر ارشد است',
    );
    expect(externalRequests).toEqual([]);
  });

  test('Quick Lock overlay has zero overlapping password input, auto-unlocks on 4th digit via keyboard/keypad, and non-PIN user is guided to PIN setup', async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Lock screen via 1-click Top Bar button
    await page.getByTestId('quick-lock-button').click();
    await expect(page.getByTestId('quick-lock-overlay')).toBeVisible();

    // MUST have ZERO visible <input type="password"> inside Quick Lock (prevents Edge ::-ms-reveal overlap)
    await expect(
      page.locator('[data-testid="quick-lock-overlay"] input[type="password"]'),
    ).toHaveCount(0);
    await expect(page.getByTestId('quick-lock-pin-dots')).toBeVisible();

    // Wrong 4-digit PIN (9999) via keypad auto-submits and shows wrong-PIN error (NEVER pinNotConfigured!)
    await page.getByTestId('pin-key-9').click();
    await page.getByTestId('pin-key-9').click();
    await page.getByTestId('pin-key-9').click();
    await page.getByTestId('pin-key-9').click();
    await expect(page.getByTestId('quick-lock-error')).toBeVisible();
    await expect(page.getByTestId('quick-lock-error')).not.toContainText('هنوز پین تنظیم نشده');

    // Valid 4-digit PIN (1234) via physical keyboard auto-unlocks immediately on the 4th digit
    await page.keyboard.type('1234');
    await expect(page.getByTestId('quick-lock-overlay')).toBeHidden();

    // Account Drawer displays unclipped "SAMAAN Web Browser" and active-script mobile digits
    await page.getByTestId('account-menu-button').click();
    await expect(page.getByTestId('account-sessions-drawer')).toBeVisible();
    await expect(page.getByTestId('session-device-label').first()).toContainText(
      'SAMAAN Web Browser',
    );
    await expect(page.getByTestId('account-sessions-drawer')).toContainText('۰۹۱۲۰۰۰۰۰۰۱');

    // Log out and sign in as Storekeeper (who has NO PIN configured yet)
    await page.getByTestId('account-logout-button').click();
    await expect(page.getByTestId('auth-screen')).toBeVisible();
    await page.getByTestId('quick-demo-storekeeper-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Compact Top Bar user pill MUST NOT show parenthetical "(انباردار آزمایشی)"
    await expect(page.getByTestId('account-menu-button')).toContainText('رضا کریمی');
    await expect(page.getByTestId('account-menu-button')).not.toContainText('انباردار آزمایشی');

    // Clicking Quick-Lock without a configured PIN MUST open Account Drawer PIN setup (NOT lock trap!)
    await page.getByTestId('quick-lock-button').click();
    await expect(page.getByTestId('quick-lock-overlay')).toHaveCount(0);
    await expect(page.getByTestId('account-sessions-drawer')).toBeVisible();
    await expect(page.getByTestId('pin-setup-required-notice')).toBeVisible();
  });

  test('Super Admin approves Sara (clean name, zero table clip), checks Orgs/Invites empty state & localized Tehran Audit Log; non-owner gets 403', async ({
    page,
  }) => {
    const externalRequests = collectExternalRequests(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Open Admin Console from promoted sidebar nav item
    await page.getByTestId('nav-item-admin').click();
    await expect(page.getByTestId('admin-console-page')).toBeVisible();

    // Users tab: verify 6 columns fit cleanly on 1366px with zero horizontal clipping & clean Sara name
    await page.getByTestId('user-filter-pending_approval').click();
    await expect(page.getByTestId('admin-users-tab')).toContainText('سارا محمدی (آزمایشی)');
    await expect(page.getByTestId('admin-users-tab')).not.toContainText(
      'سارا محمدی (در انتظار تأیید)',
    );
    // Sessions column uses unambiguous "۰ از ۱" (never reversed "۱ / ۰")
    await expect(page.getByTestId('admin-users-tab')).toContainText('۰ از ۱');
    await expect(page.getByTestId('admin-users-tab')).not.toContainText('۱ / ۰');

    const overflowPx = await page.evaluate(() => {
      const container = document.querySelector('[data-testid="admin-users-tab"] .overflow-x-auto');
      if (!container) return 0;
      return container.scrollWidth - container.clientWidth;
    });
    expect(overflowPx).toBeLessThanOrEqual(4);

    // Approve & Reject buttons share locked size="sm" rounded-xl geometry (>= 32px height, 12px radius, unclipped)
    const approveBtn = page.locator('[data-testid^="approve-user-btn-"]').first();
    const rejectBtn = page.locator('[data-testid^="reject-user-btn-"]').first();
    await expect(approveBtn).toBeVisible();
    await expect(rejectBtn).toBeVisible();
    const userActionMetrics = await page.evaluate(() => {
      const app = document.querySelector('[data-testid^="approve-user-btn-"]');
      const rej = document.querySelector('[data-testid^="reject-user-btn-"]');
      const section = document.querySelector(
        '[data-testid="admin-users-tab"] [data-testid="data-table-section"]',
      );
      if (!app || !rej || !section) return null;
      const ar = app.getBoundingClientRect();
      const rr = rej.getBoundingClientRect();
      const sr = section.getBoundingClientRect();
      return {
        appHeight: Math.round(ar.height),
        rejHeight: Math.round(rr.height),
        appRadius: getComputedStyle(app).borderRadius,
        rejRadius: getComputedStyle(rej).borderRadius,
        inside:
          ar.left >= sr.left - 1 &&
          rr.left >= sr.left - 1 &&
          ar.right <= sr.right + 1 &&
          rr.right <= sr.right + 1,
      };
    });
    expect(userActionMetrics?.appHeight ?? 0).toBeGreaterThanOrEqual(32);
    expect(userActionMetrics?.rejHeight ?? 0).toBeGreaterThanOrEqual(32);
    expect(userActionMetrics?.appRadius).toBe('12px');
    expect(userActionMetrics?.rejRadius).toBe('12px');
    expect(userActionMetrics?.inside).toBe(true);

    await approveBtn.click();
    await expect(page.getByTestId('approve-user-modal')).toBeVisible();
    await page.getByTestId('confirm-approve-user-btn').click();
    await expect(page.getByTestId('approve-user-modal')).toBeHidden();

    // Verify Sara is now in Active users list with clean name (no stale pending label) and matching Manage height
    await page.getByTestId('user-filter-active').click();
    await expect(page.getByTestId('admin-users-tab')).toContainText('سارا محمدی (آزمایشی)');
    const manageBtnMetrics = await page.evaluate(() => {
      const mng = document.querySelector('[data-testid^="manage-user-btn-"]');
      if (!mng) return null;
      return {
        height: Math.round(mng.getBoundingClientRect().height),
        radius: getComputedStyle(mng).borderRadius,
      };
    });
    expect(manageBtnMetrics?.height).toBe(userActionMetrics?.appHeight);
    expect(manageBtnMetrics?.radius).toBe('12px');

    // Edit User drawer max concurrent sessions uses active Persian digit script
    await page.locator('[data-testid^="manage-user-btn-"]').first().click();
    await expect(page.getByTestId('edit-user-drawer')).toBeVisible();
    await expect(page.getByTestId('edit-max-sessions')).toHaveValue('۱');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('edit-user-drawer')).toBeHidden();

    // Organizations & Plants tab -> localized "فعال" status badge (not raw "active"), no duplicated "(W1)" suffix, add HRSG2
    await page.getByTestId('admin-tab-orgs').click();
    await expect(page.getByTestId('admin-orgs-tab')).toBeVisible();
    const orgsText = (await page.getByTestId('admin-orgs-tab').textContent()) ?? '';
    expect(orgsText).toContain('فعال');
    expect(orgsText).not.toMatch(/\bactive\b/);
    expect(orgsText).not.toContain('(W1)');
    expect(orgsText).not.toContain('(CR)');
    expect(orgsText).not.toMatch(/Level_[A-D]|توگا|\bTUGA\b/i);

    await page.getByTestId('new-unit-code').fill('HRSG2');
    await page.getByTestId('new-unit-name-fa').fill('بویلر بازیاب ۲');
    await page.getByTestId('new-unit-name-en').fill('HRSG Unit 2');
    await page.getByTestId('add-unit-submit').click();
    await expect(page.getByTestId('project-units-list')).toContainText('HRSG2');

    // Invites tab -> verify clean DataTable empty state renders before any invite is created
    await page.getByTestId('admin-tab-invites').click();
    await expect(page.getByTestId('admin-invites-tab')).toBeVisible();
    await expect(page.getByTestId('data-table-empty')).toBeVisible();

    // Security Audit Log tab -> Refresh button moved inside DataTable header, labeled "بروزرسانی", localized event labels, Persian Tehran digits, readable actor/device
    await page.getByTestId('admin-tab-audit').click();
    await expect(page.getByTestId('admin-audit-tab')).toBeVisible();
    const auditTableRefresh = page
      .getByTestId('admin-audit-tab')
      .getByTestId('data-table-section')
      .getByTestId('audit-refresh-button');
    await expect(auditTableRefresh).toBeVisible();
    await expect(auditTableRefresh).toContainText('به‌روزرسانی');
    await expect(auditTableRefresh).not.toContainText('مشاهده');

    const auditText = (await page.getByTestId('admin-audit-tab').textContent()) ?? '';
    expect(auditText).toContain('تأیید عضویت کاربر');
    expect(auditText).not.toContain('user_approved');
    expect(auditText).not.toContain('login_success');
    // Both Jalali date AND Tehran HH:mm MUST use Persian digits in FA mode (chronological Date · Time with BiDi isolates)
    expect(auditText).toMatch(
      /[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}[\u2069\u200F\s]*·[\u2066\u200F\s]*[۰-۹]{2}:[۰-۹]{2}/,
    );
    // Human-readable actor & device (no raw UUID or web-demo-...)
    expect(auditText).toContain('آرش ذوقی');
    expect(auditText).toContain('مرورگر وب');
    expect(auditText).not.toMatch(/web-[a-f0-9-]{6,}/i);

    // Verify Privacy Blur protects audit log cells immediately
    await page.keyboard.press('Alt+KeyH');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const cells = Array.from(document.querySelectorAll('.privacy-sensitive:not(input)'));
          return cells.filter((el) => getComputedStyle(el).filter.includes('blur(6px)')).length;
        }),
      )
      .toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Alt+KeyH');

    // Log out via Account Drawer and sign in as non-owner Storekeeper
    await page.getByTestId('account-menu-button').click();
    await expect(page.getByTestId('account-sessions-drawer')).toBeVisible();
    await page.getByTestId('account-logout-button').click();
    await expect(page.getByTestId('auth-screen')).toBeVisible();

    await page.getByTestId('quick-demo-storekeeper-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Non-owner MUST NOT see Admin nav item
    await expect(page.getByTestId('nav-item-admin')).toHaveCount(0);

    // Direct navigation to #/admin MUST show clean 403 Access Denied screen
    await page.goto('/#/admin', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('admin-access-denied')).toBeVisible();

    expect(externalRequests).toEqual([]);
  });

  test('supports full Org/Project/Unit/Warehouse/Location CRUD, soft-deleted unit re-creation, and inline 409 / validation errors', async ({
    page,
  }) => {
    test.setTimeout(45_000);
    const externalRequests = collectExternalRequests(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Go to Admin Console -> Organizations & Plants
    await page.getByTestId('nav-item-admin').click();
    await page.getByTestId('admin-tab-orgs').click();
    await expect(page.getByTestId('admin-orgs-tab')).toBeVisible();

    // Org card does NOT duplicate (MD1) next to MD1 CodePill
    await expect(page.getByTestId('organizations-list')).not.toContainText('مپنا توسعه یک (MD1)');

    // Duplicate Org code (MD1) MUST keep modal open and display prominent red 409 error banner
    await page.getByTestId('new-org-btn').click();
    await expect(page.getByTestId('org-modal')).toBeVisible();
    await page.getByTestId('org-code-input').fill('MD1');
    await page.getByTestId('org-fa-input').fill('تکراری');
    await page.getByTestId('org-en-input').fill('Duplicate Org');
    await page.getByTestId('org-modal-save').click();
    await expect(page.getByTestId('org-modal')).toBeVisible();
    await expect(page.getByTestId('org-modal-error')).toContainText('MD1');

    // Create new Org MD2 and Edit it cleanly
    await page.getByTestId('org-code-input').fill('MD2');
    await page.getByTestId('org-fa-input').fill('مپنا توسعه دو');
    await page.getByTestId('org-en-input').fill('MAPNA Development 2');
    await page.getByTestId('org-modal-save').click();
    await expect(page.getByTestId('org-modal')).toBeHidden();

    await page.getByTestId('edit-org-btn-MD2').click();
    await expect(page.getByTestId('org-modal')).toBeVisible();
    await page.getByTestId('org-fa-input').fill('مپنا توسعه دو');
    await page.getByTestId('org-modal-save').click();
    await expect(page.getByTestId('org-modal')).toBeHidden();

    // Create new Project TH under MD2 -> verify singular label "سازمان مجری" & 8 auto-seeded units
    await page.getByTestId('new-project-btn').click();
    await expect(page.getByTestId('project-modal')).toBeVisible();
    await expect(page.getByTestId('project-modal')).toContainText('سازمان مجری');
    await expect(page.getByTestId('project-modal')).not.toContainText('سازمان‌های مجری');
    await page.getByTestId('proj-org-select').selectOption({ label: 'مپنا توسعه دو (MD2)' });
    await page.getByTestId('proj-code-input').fill('TH');
    await page.getByTestId('proj-fa-input').fill('نیروگاه تربت حیدریه');
    await page.getByTestId('proj-en-input').fill('Torbat Heydarieh Power Plant');
    await page.getByTestId('project-modal-save').click();
    await expect(page.getByTestId('project-modal')).toBeHidden();

    // 8 standard units auto-seeded on TH + clean empty-state for Warehouses/Zones
    await expect(page.locator('[data-testid^="unit-chip-"]')).toHaveCount(8);
    await expect(page.getByTestId('empty-zones-state')).toBeVisible();

    // Duplicate Project code TH under MD2 -> prominent inline 409 error inside open modal
    await page.getByTestId('new-project-btn').click();
    await page.getByTestId('proj-org-select').selectOption({ label: 'مپنا توسعه دو (MD2)' });
    await page.getByTestId('proj-code-input').fill('TH');
    await page.getByTestId('proj-fa-input').fill('پروژه تکراری');
    await page.getByTestId('proj-en-input').fill('Duplicate Plant');
    await page.getByTestId('project-modal-save').click();
    await expect(page.getByTestId('project-modal')).toBeVisible();
    await expect(page.getByTestId('project-modal-error')).toContainText('TH');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('project-modal')).toBeHidden();

    // Unit empty Persian name -> inline localized error (zero native browser validation block)
    await page.getByTestId('new-unit-code').fill('TURB1');
    await page.getByTestId('add-unit-submit').click();
    await expect(page.getByTestId('unit-form-error')).toContainText('نام فارسی واحد');

    // Create TURB1 -> Edit TURB1 -> Delete TURB1 -> Re-create exact same code TURB1!
    await page.getByTestId('new-unit-name-fa').fill('توربین کمکی ۱');
    await page.getByTestId('add-unit-submit').click();
    await expect(page.getByTestId('unit-chip-TURB1')).toBeVisible();

    await page.getByTestId('edit-unit-btn-TURB1').click();
    await expect(page.getByTestId('edit-unit-modal')).toBeVisible();
    await page.getByTestId('edit-unit-fa').fill('توربین کمکی ویرایش‌شده');
    await page.getByTestId('edit-unit-save').click();
    await expect(page.getByTestId('unit-chip-TURB1')).toContainText('توربین کمکی ویرایش‌شده');

    await page.getByTestId('delete-unit-btn-TURB1').click();
    await expect(page.getByTestId('unit-chip-TURB1')).toHaveCount(0);

    await page.getByTestId('new-unit-code').fill('TURB1');
    await page.getByTestId('new-unit-name-fa').fill('توربین کمکی بازسازی‌شده');
    await page.getByTestId('add-unit-submit').click();
    await expect(page.getByTestId('unit-chip-TURB1')).toContainText('توربین کمکی بازسازی‌شده');

    // Add & Edit Warehouse Zone + Add Storage Location on newly created plant TH
    await page.getByTestId('add-warehouse-btn').click();
    await expect(page.getByTestId('warehouse-modal')).toBeVisible();
    await page.getByTestId('wh-code-input').fill('W1');
    await page.getByTestId('wh-fa-input').fill('انبار بسته تربت');
    await page.getByTestId('warehouse-modal-save').click();
    await expect(page.getByTestId('warehouse-chip-W1')).toBeVisible();

    await page.getByTestId('edit-warehouse-btn-W1').click();
    await page.getByTestId('wh-fa-input').fill('انبار مرکزی تربت');
    await page.getByTestId('warehouse-modal-save').click();
    await expect(page.getByTestId('warehouse-chip-W1')).toContainText('انبار مرکزی تربت');

    await page.getByTestId('add-location-btn').click();
    await expect(page.getByTestId('location-modal')).toBeVisible();
    await expect(page.getByTestId('location-modal')).not.toContainText(
      /Level_[A-D]|توگا|\bTUGA\b/i,
    );
    await page.getByTestId('loc-code-input').fill('W1-A1');
    await page.getByTestId('loc-level-input').fill('قفسه A طبقه ۱');
    await page.getByTestId('location-modal-save').click();
    await expect(page.getByTestId('project-locations-list')).toContainText('W1-A1');

    expect(externalRequests).toEqual([]);
  });

  test('displays Invites 0 of 1 + Tehran expiry, uniform Sidebar org code, and true multi-tenant Dashboard isolation on project switch', async ({
    page,
  }) => {
    const externalRequests = collectExternalRequests(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('quick-demo-owner-login').click();
    await expect(page.getByTestId('data-table-section')).toBeVisible();

    // Sidebar displays uniform "Org (CODE)" and UI Lab range badge renders unambiguous "از ۱۱ تا ۱۷"
    await expect(page.getByTestId('desktop-sidebar')).toContainText('مپنا توسعه یک (MD1)');
    await expect(page.getByTestId('dashboard-page')).toContainText('از ۱۱ تا ۱۷');

    // Create Org MD2 + Project TH & edit Project TH name
    await page.getByTestId('nav-item-admin').click();
    await page.getByTestId('admin-tab-orgs').click();
    await page.getByTestId('new-org-btn').click();
    await page.getByTestId('org-code-input').fill('MD2');
    await page.getByTestId('org-fa-input').fill('مپنا توسعه دو');
    await page.getByTestId('org-en-input').fill('MAPNA Development 2');
    await page.getByTestId('org-modal-save').click();
    await expect(page.getByTestId('org-modal')).toBeHidden();

    await page.getByTestId('new-project-btn').click();
    await page.getByTestId('proj-org-select').selectOption({ label: 'مپنا توسعه دو (MD2)' });
    await page.getByTestId('proj-code-input').fill('TH');
    await page.getByTestId('proj-fa-input').fill('نیروگاه تربت حیدریه');
    await page.getByTestId('proj-en-input').fill('Torbat Heydarieh Power Plant');
    await page.getByTestId('project-modal-save').click();
    await expect(page.getByTestId('project-modal')).toBeHidden();

    await page.getByTestId('edit-project-btn-TH').click();
    await page.getByTestId('proj-fa-input').fill('نیروگاه سیکل ترکیبی تربت حیدریه');
    await page.getByTestId('project-modal-save').click();
    await expect(page.getByTestId('project-modal')).toBeHidden();

    // Invites tab: active Persian digits in modal, "۰ از ۱" usage, and Tehran expiry column
    await page.getByTestId('admin-tab-invites').click();
    await page.getByTestId('create-invite-btn').click();
    await expect(page.getByTestId('invite-max-uses')).toHaveValue('۱');
    await expect(page.getByTestId('invite-exp-hours')).toHaveValue('۷۲');
    await page.getByTestId('create-invite-submit').click();
    await expect(page.getByTestId('create-invite-modal')).toBeHidden();
    await expect(page.getByTestId('admin-invites-tab')).toContainText('۰ از ۱');
    await expect(page.getByTestId('admin-invites-tab')).not.toContainText('۱ / ۰');
    await expect(page.locator('[data-testid^="invite-expires-"]').first()).toContainText(
      /[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}[\u2069\u200F\s]*·[\u2066\u200F\s]*[۰-۹]{2}:[۰-۹]{2}/,
    );
    // Invites table fits cleanly inside card on 1366px desktop (zero overflow & unclipped revoke button)
    const inviteOverflow = await page.evaluate(() => {
      const wrap = document.querySelector('[data-testid="admin-invites-tab"] .overflow-auto');
      const revokeBtn = document.querySelector('[data-testid="admin-invites-tab"] tbody button');
      const card = document.querySelector(
        '[data-testid="admin-invites-tab"] [data-testid="data-table-section"]',
      );
      if (!wrap || !revokeBtn || !card) return null;
      const br = revokeBtn.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      return {
        scrollDiff: wrap.scrollWidth - wrap.clientWidth,
        btnInsideLeft: br.left >= cr.left - 1,
        btnInsideRight: br.right <= cr.right + 1,
      };
    });
    expect(inviteOverflow?.scrollDiff ?? 99).toBeLessThanOrEqual(2);
    expect(inviteOverflow?.btnInsideLeft).toBe(true);
    expect(inviteOverflow?.btnInsideRight).toBe(true);

    // Switch active plant in Top Bar to TH -> verify uniform Sidebar org "مپنا توسعه دو (MD2)" & TRUE multi-tenant Dashboard isolation!
    await page.getByTestId('project-switcher-button').click();
    await page.getByTestId('switch-project-TH').click();
    await expect(page.getByTestId('desktop-sidebar')).toContainText('مپنا توسعه دو (MD2)');

    await page.getByTestId('nav-item-dashboard').click();
    await expect(page.getByTestId('dashboard-page')).toContainText(
      'نمای کلی انبار نیروگاه سیکل ترکیبی تربت حیدریه',
    );
    await expect(page.getByTestId('dashboard-page')).not.toContainText(
      'نمای کلی انبار نیروگاه نکا',
    );
    await expect(page.getByTestId('data-table-empty')).toContainText(
      'هنوز سندی برای «نیروگاه سیکل ترکیبی تربت حیدریه (TH)» ثبت نشده است.',
    );

    expect(externalRequests).toEqual([]);
  });
});
