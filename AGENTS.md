# SAMAAN v6.2 — Agent Constitution (Read First, Every Session)

**SAMAAN (سمان — سامانه مدیریت انبارهای نیروگاهی)** is an offline-first, 100% modular,
multi-project Power-Plant Site Warehouse Management System (PWA + API + PostgreSQL).

- **Creator & Product Owner:** Arash Zoghi (آرش ذوقی — کارشناس انبار تجهیزات)
- **First Active Employer / Project:** MAPNA MD1 (شرکت احداث و توسعه نیروگاه‌های مپنا – توسعه یک) → Neka Combined Cycle Power Plant (`NK`)
- **Repository:** `https://github.com/psloveGIT/SAMAAN` (Public repo — STRICT zero-real-data policy)

The owner is NOT a programmer. Always communicate with him in clear, simple Persian.
Whenever he needs to run a command or click a UI option, give exact step-by-step instructions
or copy-paste commands for `cmd.exe`. Never ask him to manually edit code or config files.

---

## Mandatory Read Order (Source of Truth)

Before planning or editing any code, read in this order:

1. `docs/01-product.md`
2. `docs/02-architecture.md`
3. `docs/03-domain-model.md`
4. `docs/04-forms.md`
5. `docs/05-import-export.md`
6. `docs/06-design-system.md`
7. `docs/07-roles-permissions.md`
8. `docs/08-roadmap.md`
9. `docs/09-open-questions.md`
10. `docs/10-auth-registration.md`
11. `docs/11-form-purchase-request.md`
12. `docs/12-field-addons.md`
13. `docs/PROGRESS.md` (read before every task; update after every task)

If code and docs disagree, **docs win**. If docs appear inconsistent, log a proposal in
`docs/PROGRESS.md` under `## Proposals`, notify the owner in Persian, and wait.

---

## Windows Environment Guard (CRITICAL)

- On the owner's Windows workstation, **64-bit Windows PowerShell is blocked by Group Policy**.
- `cmd.exe` and `Windows PowerShell (x86)` work; Node.js `v26.x` and `pnpm v12.x` are installed.
- **NEVER rely on 64-bit PowerShell scripts or `.ps1` hooks.** Use cross-platform Node scripts or `cmd.exe` commands (`pnpm typecheck`, `pnpm check`, `pnpm test`, `pnpm build`).
- **To verify code on this PC, Gemini 4 Neon MUST call the `run_samaan_check` MCP tool (`scripts/samaan-checks-mcp.mjs`) instead of the blocked built-in shell.**
- If the `run_samaan_check` MCP server is unavailable in a session, write and statically verify all code carefully and provide the owner exact `cmd.exe` verification commands to run inside `D:\SAMAAN-v6`.

---

## Golden Engineering Rules (Non-Negotiable)

1. **100% Zero-Coupling Modularity:** Nothing plant-specific in core code. Employers, projects,
   units (Gas/Steam/BOP), parties, warehouses, locations, numbering patterns, form templates,
   signers, checklists, thermal/A4 label layouts, posting rules, optional pre-entry forms
   (e.g. Neka 2-page security form), and Phase 7.5/8 field add-ons are DATA/CONFIG or
   feature-flagged plugins that can be disabled or removed without breaking core.
2. **Append-Only Stock Ledger:** Stock changes ONLY through posted documents writing to
   `stock_moves`. Never mutate a balance directly. Corrections = reversal documents.
3. **Partial & One-Shot MIV:** Support both immediate 1-shot issuance and multi-stage partial
   issuance (`miv_requests` → one or more `miv_issues`) cleanly in the ledger.
4. **Exact Decimals, Never Floats:** Use Postgres `numeric` and client `decimal.js` for all
   quantities, weights, dimensions (stored in mm), and IRR amounts. Round on display only.
5. **Iran-First Dates & Normalization:** Store dates as ISO Gregorian (`date`/`timestamptz`,
   zone `Asia/Tehran`); display/accept Jalali by default (Gregorian on hover/popover).
   Normalize all inputs: Persian/Arabic digits → Latin in codes/keys, `ي→ی`, `ك→ک`, trim,
   ZWNJ-aware search.
6. **Zero External Runtime Dependencies:** No CDN, no Google Fonts CDN, no external icon CDN,
   no external captcha/analytics. All fonts (Vazirmatn, Inter, JetBrains Mono) and assets are
   self-hosted in the bundle. Optional external integrations (weather, AI, Bale/Eitaa/Rubika/SMS)
   are server-proxied and OFF by default.
7. **Offline-First + Local PGlite / Prod Postgres:**
   - Web client reads from IndexedDB (Dexie) and queues writes via idempotent commands (`command_id`).
   - Local development uses **PGlite** (zero-install embedded Postgres via Drizzle) so the owner
     never needs admin rights to install PostgreSQL on Windows; production uses **PostgreSQL 16**
     on ArvanCloud with identical schema & queries.
   - Support a clean static **GitHub Pages Demo Mode** (`VITE_DEMO_MODE=true`) using synthetic data
     and IndexedDB so the owner can preview UI/UX on mobile at `https://psloveGIT.github.io/SAMAAN/`.
8. **Public Repo Privacy Guard:** `samples/` contains real company data and is strictly git-ignored.
   NEVER commit real Excel rows, real forms, real personnel mobiles, or `.env` secrets. All seeds
   and fixtures MUST be synthetic.
9. **Security & Auth Integrity:** Server enforces all permissions, single-session policy (default 1
   active session per user unless owner grants multi-session), `@mapnagroup.com` verified badge,
   offline PIN/Biometric unlock, and audit logging.
10. **Strict Design & RTL/BiDi Law:** Follow `docs/06-design-system.md` and `.agents/rules/` strictly:
    4 equal-halo Liquid Glass themes, Outdoor Sunlight High-Contrast, Eye-Care Blue-Light filter,
    adaptive dual-mode Power Cube SVG icon, NEVER `font-mono` on Persian text/digits, NEVER native
    `<input type="time">` in Persian mode.

---

## Single-Folder 100% Gemini 4 Neon Workflow (Antigravity)

Work in ONE repository folder (`D:\SAMAAN-v6`) on branch `main` with **Gemini 4 Neon** as the sole end-to-end engineering model:

| Role (Focused Phased Turns)    | Ownership & Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Gemini 4 Neon (End-to-End)** | Core architecture, backend (`apps/api`), PostgreSQL/PGlite schema & append-only ledger (`stock_moves`), `packages/shared` domain contract & RBAC, legacy Excel importer (`packages/importer`), official QA form engine (`packages/forms`), all frontend UI/UX (`apps/web`), 4-theme Equalized Liquid Glass design system, RTL/BiDi craft, **AND** independent end-of-phase self-audit (code, security, modularity & RTL) via `samaan-checks` MCP. |

_Automated Quality Verification:_ Every focused phased turn keeps `guard:privacy`, Biome (`check`), `typecheck`, `Vitest` unit/integration tests, `build`, and `Playwright` E2E tests (including zero-external-origin network check) green via the `samaan-checks` MCP tool (`cmd.exe /c pnpm <action>`) before any phase stop point.

---

## Working Loop & Definition of Done

1. Restate the task in 2–3 simple Persian lines.
2. Outline a short plan (files, schema/API/UI changes, tests).
3. Implement cleanly using shared UI primitives and strict TypeScript.
4. Verify: `pnpm typecheck && pnpm check && pnpm test && pnpm build` (plus Playwright E2E for UI).
5. Update `docs/PROGRESS.md` (Done / Next / Known Issues).
6. Report to the owner in Persian: what was built, exact `cmd.exe` commands to verify, and what to check in browser.

## Stop Points (Mandatory Wait for Owner Approval)

- End of every Phase (0 through 8) after focused Gemini 4 Neon implementation, independent self-audit, and all automated `samaan-checks` MCP gates pass.
- Before any destructive DB/Git action.
- After writing `docs/legacy-mapping.md` (Phase 2).
- After generating placeholdered form templates (Phase 5).
- Before deploying to ArvanCloud VPS (Phase 7).
