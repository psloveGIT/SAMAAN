# 10 — Authentication, Sessions & Registration (v6.2)

## Principles

- Anyone may register, but a pending user receives **zero project data** until approved (or registered via a valid auto-approve invite).
- **Owner Account:** Never created through UI; provisioned strictly via server CLI (`pnpm samaan:create-owner`). Recovery: `pnpm samaan:reset-owner`.
- **Zero Third-Party Auth/Captcha:** All authentication, honeypots, and math/visual captchas run 100% on our own server.
- All auth events write to `auth_events` and mirror to `audit_log`.

## Registration Modes (`registration.mode` per project)

- `open_with_approval` (default for NK): Project visible in sign-up form; awaits approval.
- `invite_only`: Project hidden; requires valid invite code/link.
- `closed`: No new sign-ups.
  Global switch `registration.enabled` (default `true`).

## Sign-Up Form (`/register`, Single Screen, RTL)

- Full name (FA required, EN optional)
- Iranian Mobile `09XXXXXXXXX` (required, unique, Persian digits normalized)
- Email (optional, unique if provided):
  - **Priority Trusted Badge:** Emails ending in `@mapnagroup.com` (configurable per project in `trusted_email_domains`) receive the golden **«تأیید سازمانی مپنا»** badge (`trusted_email_badge = true`).
  - **Disposable Email Blocklist:** Temporary/disposable email domains are strictly rejected using a bundled, updatable blocklist.
- Username (optional, unique, Latin)
- Password + Confirm: min 10 chars, strength meter, blocks common-password list & mobile/username match
- Job title + Organization text
- Project selection (from `open_with_approval` projects) OR Invite code
- Requested role (`supervisor`, `specialist`, `storekeeper`, `worker`, `viewer` — never `owner`/`supply_manager`)
- Local bundled captcha + Terms checkbox

## Anti-Abuse & Verification Channel (`auth.verification`)

- Rate limits: 5 sign-ups/hour per IP; 3/day per mobile; 10 OTP sends/day per target; hidden honeypot; hashed OTPs & invite codes; constant-time comparisons.
- Verification modes: `none` (default — approval is verification), `sms_otp` (pluggable Iranian gateway in `.env`), `email_otp` (SMTP).

## Account & Membership Lifecycle

- `users.status`: `pending_verification → pending_approval → active | rejected | suspended`
- `project_memberships.status`: `pending | active | rejected | suspended | expired` (optional `expires_at` for temporary staff; nightly auto-expire).
- Pending users see only «در انتظار تأیید», profile edit, cancel request, and logout. Sync endpoint returns empty for them.
- **Separated Staff:** Users are suspended/deactivated (never hard-deleted) so historical audit trails and open tasks remain intact and reassignable.

## Single-Session Policy & Offline Unlock (Restored v5.4 Rules)

1. **Single Concurrent Session Default (`users.allow_multi_session = false`):**
   - By default, each user can hold **only 1 active session/device at a time**.
   - Logging in from a second device warns the user and atomically revokes the previous session (unless the Owner explicitly enabled `allow_multi_session = true` for that user in Admin).
2. **Sessions & Login UX (`/login`):**
   - Identifier: mobile, email, or username (normalized) + password.
   - Keyboard warnings: warn if Persian characters are typed in password field; Caps Lock warning; show/hide toggle.
   - Progressive delay on failures; 10 failures → 15-minute lockout + audit + Owner alert.
   - Cookies: `httpOnly`, `Secure`, `SameSite=Strict` + CSRF token. 12h default (30-day sliding with «مرا به خاطر بسپار»).
   - Profile lists active session(s)/device(s) with «خروج از همه دستگاه‌ها».
   - Optional TOTP 2FA (recommended required for `owner` & `supply_manager`).
3. **Idle Auto-Lock & Offline Unlock:**
   - Idle auto-lock after **15 minutes** (configurable: 5 / 15 / 30 / 60 min; paused in TV wallboard mode) + 1-click manual lock.
   - Unlock offline (for up to 14 days after online login) via:
     - **Device PIN (4–6 digits, salted hash on device)** — auto-validates immediately upon entering the final digit (instant unlock on match; red error + shake + auto-clear on mismatch, zero confirm button needed).
     - **Biometric / Passkey (WebAuthn — Face ID / Touch ID / Windows Hello)** where supported by device browser.
   - Remote device revocation wipes local IndexedDB cache on next contact.

## Password Reset

- If OTP channel active: OTP to verified mobile/email.
- Otherwise: «درخواست بازنشانی رمز» → approver generates one-time 8-char reset code valid 24h (shown once).
- Any reset immediately revokes all active sessions and device PINs.

## Required Automated Security Tests

Sign-up → pending → approve → sync; pending user blocked from pull/commands; `@mapnagroup.com` badge & disposable domain rejection; invite expiry/max-uses/revoke; single-session enforcement & owner multi-session override; role-escalation rejected; rate-limits & lockout; reset revokes sessions; Persian-digit mobile normalization.
