# 00 — راهنمای عملیاتی شروع و اجرای پروژه سمان v6.2 (تیم سه‌نفره در Antigravity)

این فایل نقشه اجرایی روزمره تو برای پیش بردن پروژه **سمان (SAMAAN v6.2)** از صفر تا استقرار روی سرور آروان است.

## ۱. ترکیب ثابت تیم سه‌نفره (در یک پوشه واحد `D:\SAMAAN-v6`)
* **۱. کدنویس (Builder):** مدل `Orchestrator — Claude Opus 5.5 High` (برای کارهای سبک‌تر: `Claude Sonnet 5.5`)
* **۲. ممیز (Auditor):** مدل `Gemini 4 Neon` در یک **چت جدیدِ جداگانه**
* **۳. تست‌کننده (Tester):** اجرای تست‌های خودکار `Vitest + Playwright` (و Playwright MCP) در چت جداگانه + تأیید نهایی در `cmd.exe`

---

## ۲. چرخه طلایی هر فاز (فاز ۰ تا ۸)
برای هر فاز دقیقاً این ۴ گام را تکرار کن:

1. **گام کدنویسی (Builder — Opus 5.5 High):**
   پروژه `SAMAAN-v6` را انتخاب کن و پرامپت فاز را بده.
2. **گام تست محلی در `cmd.exe`:**
   ```cmd
   cd /d D:\SAMAAN-v6
   pnpm typecheck
   pnpm check
   pnpm test
   pnpm build
   ```
3. **گام ممیزی مستقل (Auditor — Gemini 4 Neon در چت جدید):**
   پرامپت ممیزی زیر را به `Gemini 4 Neon` بده تا بدون تعصب باگ‌ها، امنیت، ماژولاریت و BiDi را شکار کند؛ اگر موردی یافت شد، گزارشش را بده به Opus اصلاح کند.
4. **گام ذخیره روی GitHub (فقط بعد از تیک سبز):**
   ```cmd
   git add .
   git commit -m "Complete Phase X: <short title>"
   git push -u origin main
   ```

---

## ۳. پرامپت آماده فاز ۰ (همین الان برای شروع به `Orchestrator — Claude Opus 5.5 High` بده)

```text
Read AGENTS.md, all files in docs/ (01 through 12 + PROGRESS.md), and .agents/rules/*.md.
Implement **Phase 0 (Foundation, Contract, 4-Theme Liquid Glass Shell & Local PGlite/GitHub Pages Pipeline)** of SAMAAN v6.2 completely and cleanly.

Requirements for Phase 0:
1. Initialize pnpm workspace monorepo (`apps/web`, `apps/api`, `packages/shared`, `packages/importer`, `packages/forms`, `infra/`) with strict TypeScript, Biome (`pnpm check`), Vitest (`pnpm test`), Playwright (`pnpm test:e2e`), and Drizzle ORM (`pnpm db:studio`).
2. `packages/shared` (the contract): Zod schemas, TypeScript types, idempotent command envelopes, sync cursor protocol, Persian/Arabic normalization helpers, Jalali date helpers, Decimal.js wrappers, dual MAPNA ⇄ TUGA storage class translator, and Feature Flag registry skeleton (zero-coupling).
3. `apps/api`: Fastify + Drizzle configured with dual DB driver — **PGlite** for zero-install local Windows dev (`DB_DRIVER=pglite`) and **PostgreSQL 16** for ArvanCloud production (`DB_DRIVER=postgres`), plus `/api/v1/health`. Ensure 100% clean `pnpm install` on Windows Node.js v26 without requiring C++ build tools.
4. `apps/web`: React + Vite + Tailwind CSS + self-hosted fonts (`Vazirmatn`, `Inter`, `JetBrains Mono` — zero external CDNs) + PWA config + GitHub Pages Demo Mode (`base: process.env.GITHUB_ACTIONS ? '/SAMAAN/' : '/'`).
   - Build the permanent shared UI primitives (`GlassCard`, `AppModal`, `SlideDrawer`, `SectionHeader`, `AppButton`, `FormField`, `StatusBadge`, `CodePill`, `DataTable`, `TimeSelector24h`).
   - Implement the **4 Equal-Halo Liquid Glass Themes** (`white-blue` with vivid soft blue halo, `navy-gold`, `black-silver`, `green-orange`) + Glass toggle/slider (0–100%) + Outdoor Sunlight High-Contrast + Eye-Care Blue-Light filter + Adaptive Glass Power Cube SVG logo & favicon.
   - Build a clean Phase 0 preview dashboard shell (Persian RTL default + pure English LTR toggle) proving all 4 themes, RTL/BiDi rules, and Demo Mode.
5. CI & Safety: Add `.github/workflows/ci.yml` (typecheck, Biome check, unit tests, build + guard failing if any file inside `samples/` is tracked) and `.github/workflows/deploy-pages.yml` (deploys static Demo Mode of `apps/web` to GitHub Pages).
6. Add Playwright E2E test verifying **zero network requests to external origins** and all 4 themes render cleanly.
7. Update `docs/PROGRESS.md`.

IMPORTANT: Do NOT invoke 64-bit Windows PowerShell (blocked by Group Policy). If shell execution fails, stop cleanly and provide exact `cmd.exe` commands for me to run in `D:\SAMAAN-v6`.
```

---

## ۴. پرامپت استاندارد ممیزی (برای دادن به `Gemini 4 Neon` در یک چت جدید پس از هر فاز)

```text
Act as an independent, strict Senior Security, Architecture & Persian UX Auditor for SAMAAN v6.2.
Read AGENTS.md, docs/PROGRESS.md, the relevant docs/ specs for the phase just completed, and `.agents/rules/*.md`.
Audit all files created or modified in the latest phase (do NOT blindly trust the builder's summary). Check specifically for:
1. Violations of `docs/` contracts, append-only ledger integrity, Decimal precision, or zero-coupling modularity.
2. Security flaws (client-side trust, missing auth/role checks, leaked secrets/samples in public repo).
3. Persian RTL / BiDi / Typography bugs (`font-mono` on Persian/digits, native `<input type="time">`, flipped percentages/fractions, leftover Persian in English mode).
4. Design System parity across all 4 Liquid Glass themes (equal halo strength, vivid blue on white theme, Outdoor Sunlight contrast, Eye-Care filter, mobile drawer when desktop sidebar collapsed).
5. Performance issues (`transition-all`, nested blurs) or external CDN leaks.

Output a prioritized Persian audit report (Critical / Major / Minor) with exact file paths and line numbers. Do not edit code unless I approve the fix list.
```

---

## ۵. پرامپت استاندارد تست‌کننده (برای چت مستقل تست در پایان هر فاز)

```text
Act as an independent QA & Test Engineer for SAMAAN v6.2.
Read `docs/08-roadmap.md` acceptance criteria and the domain specs for the current phase.
Write comprehensive Vitest unit/integration tests and Playwright E2E tests (using `--browser msedge` or `chrome` compatibility) covering edge cases, negative-stock prevention, role-escalation blocks, offline/sync idempotency, RTL/LTR switching, and zero-external-origin requests.
Do NOT modify production business logic to make tests pass — if a real bug is uncovered, report it clearly in Persian with reproduction steps.
```
