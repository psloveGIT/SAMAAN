# SAMAAN v6.2 — Project Progress & Decisions Log

_(Read before every task. Update after every completed task.)_

## Current Phase

**Phase 1 — Turn 1 (Backend, Schema, Contracts & PGlite Tests) Verified GREEN — Ready for Turn 2 (Phase 1 Frontend UI & Playwright E2E)**

## Workflow Ownership (Locked — 100% Gemini 4 Neon)

- **Gemini 4 Neon (Sole End-to-End Model):** Owns architecture, `packages/shared` contracts & RBAC, backend (`apps/api`), PostgreSQL/PGlite schema & append-only ledger (`stock_moves`), legacy Excel importer (`packages/importer`), official QA form engine (`packages/forms`), all frontend UI/UX (`apps/web`), 4-theme Equalized Liquid Glass design system, RTL/BiDi craft, **AND** independent end-of-phase self-auditing via `samaan-checks` MCP.

## Environment Status

- Local Workspace: `D:\SAMAAN-v6`
- GitHub Remote: `https://github.com/psloveGIT/SAMAAN.git` (Public — strict privacy guard active)
- Local Tools Verified: Node.js `v26.14.0`, `pnpm 12.28.0`, Git, ECC (`minimal` for Antigravity), Context7 MCP, Playwright MCP, `samaan-checks` MCP (`scripts/samaan-checks-mcp.mjs`)
- Windows Note: 64-bit PowerShell blocked by Group Policy → automated verification runs directly via `samaan-checks` MCP (`cmd.exe /c pnpm <action>`)

## Done

- Complete v6.2 architecture audit & consolidation (`docs/01` through `docs/12` + 3 always-on rules in `.agents/rules/`).
- Cleaned up obsolete v6.1 files (`CLAUDE.md`, `docs/00-START-HERE-WORKFLOW.md`, `docs/CONTRACT-REQUESTS.md`) — verified removed from disk.
- **Phase 0 Monorepo & Guardrails:**
  - Root `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`, `packages/importer`, `packages/forms`, `infra/`), strict TypeScript configs, Biome v2 (`biome.json`), Playwright (`playwright.config.ts` with local `msedge` channel support), `.env.example`, `.editorconfig`, `.gitattributes`, and `scripts/privacy-guard.mjs`.
  - GitHub Actions workflows: `.github/workflows/ci.yml` (Privacy Guard → Biome/Typecheck/Unit Tests/Build → Playwright E2E) and `.github/workflows/deploy-pages.yml` (GitHub Pages Demo Mode with `base: '/SAMAAN/'`).
- **Phase 0 Shared Contract (`packages/shared`):**
  - Strict Zod schemas & types: Tenancy (`organizations`, `projects`, `units`, `parties`, `warehouses`, `locations`), Auth & Registration (`Role`, `SignUpSchema`, `allow_multi_session`, `max_active_sessions`, `decideSessionAdmission`, `canManageRole`, `@mapnagroup.com` trusted check, disposable email blocklist), Materials vs `stock_lots` strict separation, Operational Documents (`guard_pre_entries`, `temporary_entries`, `miv_requests`, `miv_issues`, `stock_moves`), Idempotent Commands/Outbox (`TMP-`), Sync Cursor, Preferences, and Zero-Coupling Feature-Flag Module Registry (3 presets: `simple`, `standard`, `full`).
  - Pure domain helpers + comprehensive Vitest unit tests: `uuidv7`, exact `decimal.js`, Persian/Arabic digit + `ي→ی` / `ك→ک` + ZWNJ normalizer, Iranian mobile & plate validators, Jalali/Gregorian `Asia/Tehran` helpers, RTL-safe formatters (`۳ از ۵`, isolated `%` and ranges), Excel-safe TSV copier, MAPNA ⇄ TUGA storage class translator, and append-only ledger invariants (non-negative balance, reversals, 1-shot & multi-stage partial MIV validation).
- **Phase 0 API & Workspace Packages (`apps/api`, `packages/importer`, `packages/forms`, `infra/`):**
  - Fastify 5 + Drizzle ORM configured with seamless dual driver: zero-install embedded **PGlite** (`DB_DRIVER=pglite`) for local Windows dev and **PostgreSQL 16** (`DB_DRIVER=postgres` / `DATABASE_URL`) for ArvanCloud production, plus `drizzle.config.ts` (`pnpm db:studio`), Node built-in `crypto.scrypt` pluggable password hasher (zero C++ build deps on Node 26 Windows), `/api/v1/health`, `/api/v1/meta/modules`, and Vitest integration tests.
  - `packages/importer` stage scaffold, `packages/forms` 3-layer template resolver (`Project → Organization → Global`) with unit tests, and `infra/README.md`.
- **Phase 0 Executive 4-Theme Equalized Liquid Glass UI (`apps/web`):**
  - Self-hosted variable fonts (`@fontsource-variable/vazirmatn`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`) — zero external CDNs.
  - Unified Equal-Halo Liquid Glass physics engine (`themes.css` + `modes.css`) across all 4 official themes (`white-blue` with vivid sky-blue halo, `navy-gold`, `black-silver`, `green-orange`) with identical blur, opacity, ambient glow, and top-edge specular halo math.
  - Universal overlays across all 4 themes: Glass transparency slider (`0%–100%`) + 1-click Glass OFF, Outdoor Sunlight High-Contrast Mode (WCAG AAA, zero blur, `2px` black borders), Eye-Care Blue-Light Warm Filter (`0%–70%` + Tehran-time schedule), Privacy Blur (`Alt+H`), 3 layout densities, live font scaler, and `usePreferences()` with JSON export.
  - Adaptive Frosted Glass **Power Cube SVG Logo** (`PowerCubeLogo`) + dynamic inline SVG favicon (`useDynamicFavicon`) + PWA manifest & SVG icons.
  - Complete shared UI primitives (`GlassCard`, `AppModal`, `AppDrawer`/`SlideDrawer`, `SectionHeader`, `AppButton`, `FormField`/`TextInput`, `StatusBadge`, `CodePill`, `DataTable` virtualized with Excel-safe copy, `JalaliDatePicker`, `Time24Picker`/`TimeSelector24h`, `GlassSkeleton`).
  - Live responsive Executive Neka (`NK`) Dashboard Preview Shell with 200 synthetic deterministic records, 100% pure bilingual FA RTL + EN LTR switching, interactive primitives playground, and GitHub Pages Demo Mode support.
- **Phase 0 Playwright E2E Suite (`e2e/`):**
  - `zero-external-origin.spec.ts`, `themes.spec.ts`, `i18n-bidi.spec.ts`, `mobile.spec.ts`, `privacy.spec.ts`, and `qa-regressions.spec.ts`.
- **Phase 0 30-Screenshot Live QA Polish Pass (All 14 Findings Fixed & Regression-Tested):**
  - Fixed-height viewport `AppShell` (`h-dvh overflow-hidden`) with pinned independently-scrolling `DesktopSidebar`, always-visible centered expand chevron when collapsed, ultra-compact `آتی`/`Soon` badges, and zero footer overlap.
  - 100% opaque frozen `شماره سند` column (solid theme-matched surface + zebra matching + logical scroll shadow), strict shared `<colgroup>` widths, `scrollbar-gutter: stable`, crisp Excel gridlines & alternating zebra tint, and live density scaling (`36px` / `48px` / `60px` rows + `--density-*` spacing tokens).
  - Outdoor Sunlight AAA active-item contrast fixed (`#FFFFFF` on `#0F1754`) + auto-disabled glass controls with inline notice; Eye-Care filter moved above drawers/modals (`z-[99999]`) with natural optical calibration (`0.24` max alpha); full workspace Privacy Blur (`.privacy-sensitive` across KPIs, table values, user name, mobile input) with clear `Eye`/`EyeOff` & `Glasses` toolbar icons.
  - Un-crushed EN/FA TopBar search (`min-w-[210px]`), non-truncating KPI subtitles, light 12% scrim for White-Blue theme preview, high-contrast dark checkboxes, balanced secondary footer buttons, aligned 4-column UI Lab baseline, balanced `<Time24Picker>`, active-script mobile preview, and unambiguous BiDi range badge (`۱۱ تا ۱۷` / `11 – 17`).
- **Phase 0 40-Screenshot Final Polish Pass (All 8 Items Verified & Regression-Tested):**
  - Replaced placeholder icon with bespoke luxury **3D Isometric Liquid Glass "Power Cube"** emblem ([SamaanLogo.tsx](file:///d:/SAMAAN-v6/apps/web/src/brand/SamaanLogo.tsx) / `PowerCubeLogo.tsx` + `favicon.svg` + PWA icons) inside a rounded `rx="16"` app-tile badge with directional lit 3D facets, glowing geometric "S" energy pulse, and full Dark / Light / Sunlight AAA parity.
  - Removed `(FQW15)` from Purchase Request nav label in both FA (`درخواست خرید`) and EN (`Purchase Request`).
  - Fixed Dual Gregorian Date across both `DataTable` (dynamic `132px → 236px` column width, explicit `<span dir="ltr">` BiDi isolation, localized digits, dynamic header) and `<JalaliDatePicker>` (live inline Gregorian badge below input when enabled).
  - Fixed checked `.samaan-checkbox` checkmark from RTL-mirrored `>` to physical centered `✓` across all 4 themes + Sunlight AAA.
  - Fixed EN `Rows: 200` / FA `تعداد ردیف‌ها: ۲۰۰` pill spacing, EN user pill (`Demo Admin`), widened `Doc Type` column (`192px`), aligned `<JalaliDatePicker>` and sibling inputs flush-right in RTL / flush-left in LTR, balanced `<Time24Picker>` symmetry around `:`, and pinned the Settings gear cleanly at the bottom of `DesktopSidebar` (1-click accessible even when collapsed).
- **Phase 0 Final Pre-Commit Polish Pass (All 9 Owner & QA Items Verified):**
  - Updated labels to clean production copy (`شماره همراه`, `تاریخ جلالی`, `کد تجهیز`, `اسناد عملیاتی اخیر`, `طرف حساب` and EN equivalents) with zero orphan helper words.
  - Upgraded UI motion to silky 60fps GPU-composited `transform`/`opacity` animations (`cubic-bezier(0.22, 1, 0.36, 1)`), removed layout-thrashing width transitions on Sidebar, and applied `will-change` + `contain: layout style` across drawers, modals, and the virtualized table viewport.
  - Fixed all 3 Document Detail Drawer bugs: Persian-digit aligned `معادل میلادی`, crisp Lucide `ArrowLeftRight` icon replacing garbled `⇄` with cleanly separated MAPNA / TUGA `CodePill`, and verified single pinned Settings item in Desktop Sidebar.
  - Added exact `qty()` decimal formatter stripping trailing `.000`/`٫۰۰۰`, completed UI Lab Privacy Blur coverage, synced Mobile Number input digits to active script, wrapped Font Scale stepper in `dir="ltr"`, split `Table Display` (`نمایش جدول`) into its own Settings Drawer section, surfaced live Tehran night-schedule window hours, upgraded table `مشاهده`/`View` to interactive bordered pill button with `Eye` icon + trailing horizontal scroll-edge shadow, and unified Sunlight AAA `1.5px #0F1754` TopBar icon & status/code pill borders.
- **Phase 0 CI Stabilization (GitHub Actions Linux Chromium & GitHub Pages Safeguard):**
  - Fixed headless Chromium Privacy Blur timing race in `apps/web/src/styles/modes.css` (removed 150ms `text-shadow`/`color`/`filter` transitions in favor of instantaneous `transition: none !important` snap-on + full selector parity for `data-privacy="on"` and `data-privacy-blur="true"` across inputs, textareas, non-inputs, and Sunlight AAA, preventing frame-0 unblurred leaks and `rgba(0, 0, 0, 0) 0px 0px 0px` transition interpolation).
  - Hardened `e2e/qa-regressions.spec.ts` privacy computed-style assertions with Playwright `await expect.poll(...)` (including exact `blur(6px)` verification on non-inputs and `9px` `text-shadow` on `#playground-mobile`).
  - Refined `.github/workflows/deploy-pages.yml` and `apps/web/vite.config.ts` so `actions/configure-pages@v5` (`id: pages`) runs fail-fast before install/build, stays compatible with `Settings → Pages → Source: GitHub Actions` without unsupported `GITHUB_TOKEN` enablement, and passes `steps.pages.outputs.base_path` into a slash-normalized `VITE_BASE` resolver.
- **Phase 0 Automated Verification (All 6 Gates Passed with Exit Code 0 via `samaan-checks` MCP):**
  - `guard:privacy` (409 tracked files checked, zero forbidden data/secrets)
  - `check` (Biome 2.6: 138 files checked, 0 errors, 0 warnings)
  - `typecheck` (root + all 5 workspace packages)
  - `test` (Vitest: 21 test files, 47/47 unit & live PGlite integration tests passed)
  - `build` (`apps/api/dist/server.js` + `apps/web/dist/` with bundled self-hosted fonts)
  - `test:e2e` (Playwright / MS Edge: **17/17 passed** — full zero-external-origin, 4 themes, Sunlight AAA, Glass OFF, FA RTL / pure EN LTR, mobile drawer, `Alt+H` Privacy Blur, collapsed expand & single pinned Settings gear, `36/48/60px` density, opaque sticky column, Eye-Care z-order, dual Gregorian date & DatePicker badge, Detail Drawer fixes, clean integer quantities, active-script mobile digits, LTR font stepper & Power Cube tile SVG)

- **Phase 1 — Turn 1: Workflow Consolidation + Backend, Schema & Contracts (`packages/shared` + `apps/api`):**
  - Removed all Claude Opus/Sonnet workflow references from `AGENTS.md`, `docs/08-roadmap.md`, and `docs/PROGRESS.md`, locking the **100% Gemini 4 Neon** end-to-end workflow (verified `CLAUDE.md`, `docs/00-START-HERE-WORKFLOW.md`, and `docs/CONTRACT-REQUESTS.md` are absent on disk).
  - **Shared Contracts (`packages/shared`):** Added full `docs/07` RBAC permission matrix (`src/schemas/rbac.ts`, 20 permissions + financial visibility/masking guards + zero-escalation rules), expanded disposable email blocklist + password strength + 4–6 digit PIN & 6-digit OTP validators (`src/validators.ts`), complete Phase 1 Auth/OTP/Captcha/PIN/Passkey/Admin/Audit Zod schemas (`src/schemas/auth.ts`), and multi-tenant CRUD schemas + optional plant unit/zone presets (`src/schemas/tenancy.ts`).
  - **Drizzle Schema, Dual-Driver Bootstrap, Seed & Owner CLI (`apps/api/src/db/`, `apps/api/src/cli/owner.ts`):** Implemented 18 PostgreSQL 16 / PGlite relational tables (`organizations`, `projects`, `units`, `parties`, `warehouses`, `locations`, `users`, `project_memberships`, `invites`, `registration_requests`, `sessions`, `devices`, `webauthn_credentials`, `otp_codes`, `password_reset_codes`, `captcha_challenges`, `auth_events`, `audit_log`), idempotent `ensureSchema(db)` DDL bootstrap, idempotent synthetic dev seed (`seedDevDatabase`: `MD1`, `NK`, 8 dynamic units, `W1`/`S/SS`/`CR`/`YD1` + MAPNA⇄TUGA locations, synthetic parties, 4 dev accounts), and server-only Owner CLI (`pnpm samaan:create-owner` / `pnpm samaan:reset-owner`).
  - **Fastify Security Middleware & Routes (`apps/api/src/auth/`, `apps/api/src/routes/`):**
    - Auth (`routes/auth.ts`): local math captcha, public open projects, invite preview, register (disposable blocklist, `@mapnagroup.com` badge, Iranian mobile normalization), 6-digit OTP send/verify, login with `max_active_sessions` enforcement + structured `409 SESSION_LIMIT_REACHED` & `force_replace` atomic revocation, `HttpOnly`/`SameSite=Strict` cookies + CSRF guard, session list/revoke, password forgot/reset/change (revoking all sessions & PINs), 4–6 digit device PIN setup/verify/remove, Passkey readiness, `/api/v1/me`, and `/api/v1/me/project-requests`.
    - Tenancy (`routes/tenancy.ts`): strict `requireProjectAccess` middleware rejecting pending users & cross-tenant access with HTTP `403`, `/api/v1/tenancy/context`, `/api/v1/tenancy/switch-project`, `/api/v1/sync/pull`, and project-scoped `units`/`parties`/`warehouses`/`locations`/`feature-flags` CRUD.
    - Super Admin / Owner (`routes/admin.ts`): strictly guarded by `is_owner` (`403 OWNER_REQUIRED` for all non-owners) — users list/filter, registrations, approve (multi-project roles + `max_active_sessions`), reject, session-policy update, membership management, soft-deactivate (immediately revoking all sessions, PINs & passkeys), reactivate, one-time 8-char reset code, organizations/projects/units CRUD, invites CRUD, immutable `auth_events` + `audit_log` view, and admin health summary.
  - **Phase 1 Turn 1 Verification (All 5 Sequential `samaan-checks` MCP Gates GREEN):**
    - `guard:privacy`: Exit 0 (538 tracked files checked, zero forbidden data/secrets)
    - `check`: Exit 0 (Biome: 152 files checked, 0 errors, 0 warnings)
    - `typecheck`: Exit 0 (root + all 5 workspace packages)
    - `test`: Exit 0 (Vitest: 24 test files, **59/59 tests passed** — including live in-memory PGlite integration tests covering disposable email block, `@mapnagroup.com` badge, Persian mobile normalization, full register → 6-digit OTP → pending → approve → login, `max_active_sessions` 1 vs 2 + `SESSION_LIMIT_REACHED`, cross-tenant `403`, non-owner `403`, 4-digit PIN, Cookie+CSRF, password reset, and immediate session revocation on soft-deactivation)
    - `build`: Exit 0 (`apps/api/dist/server.js` + `apps/web/dist/`)

## Next

- **Phase 1 — Turn 2 (Next Turn):** Build Phase 1 Frontend UI/UX in `apps/web` (Login, Register with local math captcha & OTP, Pending Approval screen, 4-digit Quick-Unlock PIN + Passkey screen, Project Switcher, Super Admin / Owner Panel for Approvals/Users/Sessions/Organizations/Projects/Units/Invites/Audit Logs) + Playwright E2E suite.

## Known Issues

- **Windows PowerShell Policy:** Solved for AI code verification via the local `samaan-checks` MCP server (`scripts/samaan-checks-mcp.mjs`); interactive dev servers (`pnpm dev`, `pnpm dev:api`, `pnpm db:studio`) and Git commands run in `cmd.exe`.
- **Obsolete v6.1 Files:** Verified `CLAUDE.md`, `docs/00-START-HERE-WORKFLOW.md`, and `docs/CONTRACT-REQUESTS.md` are no longer present on disk.
- **Deferred by Roadmap:** Offline Service Worker (Workbox) + PNG maskable icons and Dexie IndexedDB sync store are scoped to Phase 4; full client routing is scoped to Phase 1; initial Drizzle SQL migrations will be generated in Phase 1 (`pnpm db:generate`).
- **PGlite Single-Process Lock:** Stop `pnpm dev:api` before launching `pnpm db:studio` against the same `.pglite/samaan` directory.

## Proposals (Waiting for Owner)

- None.

## Decisions Log

- **1405/09/17 (v6.0):** Adopted clean from-scratch offline-first architecture with PostgreSQL + append-only stock ledger + 3-layer QA form engine.
- **1405/09/17 (v6.1):** Added self-registration with approval, invites, server-CLI owner provisioning, and Purchase Request (`MD1EX-FQW15/01-05`).
- **1405/09/18 (v6.2 — Locked):**
  - Adopted unified single-folder **100% Gemini 4 Neon Workflow** in Antigravity (focused phased turns + independent end-of-phase self-audit via `samaan-checks` MCP).
  - Fixed 7 domain/architecture gaps: separated `stock_lots` from `materials`; split `miv_requests` & `miv_issues` (1-shot + partial issuance); added optional Neka 2-page `guard_pre_entries`; added lightweight `temporary_entries` list; added `mr` & `resupply_obligations`; confirmed `FQP02/03-03` title («مواد و تجهیزات ناشناخته»); separated official QA labels (no QR) from operational A4 + Thermal Roll QR labels.
  - Restored v5.4 security & field essentials: single-session default + owner multi-session override (`allow_multi_session` + `max_active_sessions`), `@mapnagroup.com` badge, offline PIN/Biometric unlock, MAPNA ⇄ TUGA dual storage class translator, 5-year spares ring-fencing, 7-channel modular notification hub.
  - Locked `docs/06-design-system.md`: 4 Equal-Halo Liquid Glass themes (`white-blue` with vivid sky-blue halo, `navy-gold`, `black-silver`, `green-orange`) sharing unified `--glass-alpha: 0.67`, `--glass-blur-base: 14px`, `--halo-bg-opacity: 0.44`, and `--halo-top-opacity: 0.88`, plus Sunlight High-Contrast, Eye-Care Blue-Light filter, and Adaptive Glass Power Cube SVG icon.
  - Self-hosted variable fonts via `@fontsource-variable/*` bundled directly by Vite (zero CDN dependencies); `SlideDrawer` and `TimeSelector24h` exported as aliases of `AppDrawer` and `Time24Picker`.
  - Used Node.js built-in `crypto.scrypt` behind a pluggable `PasswordHasher` interface to guarantee zero C++ native build friction on Windows Node v26 (seamlessly swappable to Argon2id on Linux prod).
  - Locked infrastructure: Local dev via zero-install **PGlite** (auto-selected when `DATABASE_URL` is absent); production on ArvanCloud **2 vCPU / 4 GB RAM / 30 GB SSD / Ubuntu 24.04 LTS** + Arvan Object Storage backups; public GitHub Pages Demo Mode at `https://psloveGIT.github.io/SAMAAN/`.
  - Preserved all v5.4 productivity & field tools cleanly as zero-coupling Phase 7.5 plugins in `docs/12-field-addons.md`.
- **1405/09/19 (Phase 1 Turn 1 — Locked Reconciliations):**
  - Switched project permanently to **100% Gemini 4 Neon** end-to-end ownership (`AGENTS.md`, `docs/08-roadmap.md`, `docs/PROGRESS.md`).
  - Reconciled terminology with locked `docs/01`, `docs/03`, `docs/07`, `docs/10`: kept canonical `organizations` table/schema (matching `docs/01` & `docs/03`), modeled Super Admin as `is_owner = true` + `owner` role (rank 70, CLI-provisioned only), unified `auth_events` + `audit_log` append-only mirroring (`docs/10`), and supported both `409 SESSION_LIMIT_REACHED` warning + `force_replace: true` atomic revocation (`max_active_sessions` default `1`, Owner-configurable up to `10`).
