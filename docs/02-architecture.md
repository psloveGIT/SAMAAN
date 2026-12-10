# 02 — Architecture & Infrastructure (v6.2)

## Shape & Repository Layout

Offline-first PWA + Fastify API + PostgreSQL in a single unified monorepo (`D:\SAMAAN-v6`, GitHub: `https://github.com/psloveGIT/SAMAAN`).

```
SAMAAN-v6/
  .agents/
    rules/          Always-on ECC rules (design-system, persian-rtl-qa, core-guards)
  .github/
    workflows/      ci.yml (typecheck/check/test/build + privacy guard), deploy-pages.yml
  apps/
    web/            React 19 + Vite PWA (Full Mode + GitHub Pages Demo Mode)
    api/            Fastify HTTP API, Sync Engine, Auth, Files, Forms, Importer
  packages/
    shared/         THE CONTRACT: Zod schemas, types, commands, sync protocol,
                    Dexie schema, pure domain helpers (ledger, numbering, Jalali,
                    normalization, MAPNA⇄TUGA translator, feature-flag registry)
    importer/       3-stage Legacy Excel Import & exact 4-sheet Export
    forms/          3-layer QA template resolver, pagination, docx/xlsx/pdf engine
  infra/            Ubuntu 24.04 setup scripts, Nginx, systemd, Arvan S3 backup scripts
  docs/             00–12 specification documents + PROGRESS.md
  samples/          REAL company data — STRICTLY GIT-IGNORED (never committed)
```

## Locked Technology Stack

- **Language & Package Manager:** TypeScript (strict) everywhere; `pnpm` workspaces (`pnpm 12.x`, Node.js `v22+` / `v26` compatible).
- **Code Quality & QA:** **Biome** (`pnpm check` for linting + formatting), **Vitest** (unit & API integration), **Playwright** (E2E + zero-external-origin test + MS Edge/Chrome local support), **Drizzle Studio** (`pnpm db:studio`).
- **Web (`apps/web`):** React + Vite, Tailwind CSS v4, accessible headless primitives (Radix-style) wrapped in shared SAMAAN UI components, TanStack Router / Query / Table + virtualization, `react-hook-form` + `zod`, `i18next`, bundled `lucide-react`, Dexie (IndexedDB), `vite-plugin-pwa` (Workbox), `decimal.js`, Jalali date library, offline QR/barcode camera scanner + USB/Bluetooth HID gun scanner listener, self-hosted fonts (`Vazirmatn`, `Inter`, `JetBrains Mono`).
- **API (`apps/api`):** Node.js + Fastify, Drizzle ORM + SQL migrations, password hashing (Argon2id with Node 26 Windows prebuild/WASM safety), `pino` structured logs, `zod` validation, OpenAPI generation.
- **Dual Database Strategy (Zero-Friction Dev → Production):**
  - **Local Windows Dev (`DB_DRIVER=pglite`):** Embedded **PGlite** running real PostgreSQL SQL inside Node.js — requires ZERO PostgreSQL installation and ZERO Windows admin rights.
  - **Production ArvanCloud (`DB_DRIVER=postgres`):** Native **PostgreSQL 16** on Ubuntu 24.04 LTS using the exact same Drizzle schema & migrations.
- **Files & Forms:** `sharp` (auto-resize to WebP max 1600px, ~150KB target + 320px thumbnail, configurable quality & optional photo stamp), `exceljs` (streaming mode for large sheets), `docxtemplater` + `pizzip`, LibreOffice headless (concurrency 1, on-demand PDF rendering).

## Production Server Layout (ArvanCloud VPS — Economy & Stability)

- **Specs:** 2 vCPU, **4 GB RAM**, **30 GB SSD**, **Ubuntu 24.04 LTS** (proven ArvanCloud mirrors, LTS support through 2029), domain `samaanapp.ir`.
- **No Docker:** Direct native install (Node.js LTS in `/opt/node`; PostgreSQL 16, Nginx, Certbot, LibreOffice via Ubuntu apt / Arvan mirrors) to avoid Docker registry disruptions in Iran.
- **Memory Budget (4 GB RAM + 2 GB Swap):** PostgreSQL ~700 MB (`shared_buffers = 512MB`), `samaan-api` ~300 MB, `samaan-worker` (`MemoryMax=1500M`, concurrency 1 for LibreOffice PDF & large Excel streaming), OS/Nginx ~400 MB — generous headroom with zero OOM crashes.
- **Disk Budget (30 GB SSD + Arvan Object Storage):**
  - OS + Packages + Swap (~7 GB), PostgreSQL + Releases (~4 GB), Active WebP photos & form files in `/var/lib/samaan/files/<project>/<yyyy>/<mm>/` (~15 GB headroom).
  - **Off-Server Backups:** Nightly 02:00 `Asia/Tehran` encrypted backups (`pg_dump -Fc` + files encrypted with `age`) are pushed directly to **ArvanCloud Object Storage (S3-compatible)** — keeping only 3 most recent rolling snapshots locally so the 30 GB SSD never fills up. Retention on Object Storage: 30 daily, 8 weekly, 12 monthly + monthly restore test.
- **Zero-Downtime Rollback:** Tarball releases in `/opt/samaan/releases/<version>` with atomic symlink `current`.

## GitHub Pages Public Preview Mode

- Because `psloveGIT/SAMAAN` is a Public repository:
  1. `ci.yml` includes a mandatory **Privacy Guard** step failing CI if `samples/`, `.env`, or unapproved binary spreadsheets/docs exist in Git.
  2. `deploy-pages.yml` builds `apps/web` with `VITE_DEMO_MODE=true` and `base: '/SAMAAN/'`, deploying to `https://psloveGIT.github.io/SAMAAN/`.
  3. In Demo Mode, API calls resolve to an in-browser synthetic mock sync engine backed by IndexedDB — zero real data, full UI/theme/mobile verification.

## API Contract (`/api/v1`)

- Auth & Registration: `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/totp/*`, `GET /auth/invite/:code`, `POST /auth/otp/send|verify`, `POST /auth/password/forgot|reset|change`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `GET /me`, `POST /me/project-requests`
- Admin & Membership: `GET /admin/registrations`, `POST /admin/registrations/:id/approve|reject`, `GET|POST|DELETE /admin/invites`, `POST /admin/users/:id/reset-code|suspend`, `PATCH /admin/users/:id/session-policy`, `PATCH /admin/memberships/:id`, `GET /admin/health`
- Sync & Commands: `POST /commands` (idempotent batch by `command_id`), `GET /sync/pull?project=&since=<change_seq>&limit=`
- Files, Forms & Excel: `POST /files` (chunked, resumable), `GET /files/:id`, `POST /forms/render`, `GET /forms/templates`, `POST /import/legacy`, `POST /import/:id/commit`, `GET /export/legacy?project=&sheet=`
- Notifications & Plugins: `GET /notifications`, `POST /notifications/read`, `GET|PATCH /projects/:id/feature-flags`
- Health: `GET /health`

## Offline-First & Sync Protocol

1. **Reads** always come from IndexedDB (`Dexie`). Client pulls project changes via per-project `change_seq` cursor on start, every 60s online, and after each command batch.
2. **Writes** enqueue typed commands (`command_id` UUIDv7, `device_id`, `user_id`, `created_at`, `base_version`) in the local outbox with optimistic UI («در صف همگام‌سازی»).
3. **Server Transaction:** Authenticate → Verify active session (single-session rule) → Authorize role+project → Validate (Zod + domain rules) → Apply → Allocate final sequence numbers → Append `stock_moves` → Bump `change_seq` → Cache result by `command_id` (idempotent replay).
4. **Offline Numbering:** Temporary badge `TMP-<deviceShort>-<seq>`; replaced cleanly by server sequence upon posting.
5. **Conflict Resolution:** Stock movements use append-only intent commands (no lost counts). Master-data updates check `base_version` and surface side-by-side resolution in «مشکلات همگام‌سازی». Any posting that would create negative stock is rejected cleanly with explanation while keeping the draft intact.
6. **PWA Zero-Interruption Update:** New service worker versions notify via a gentle toast bar («نسخه جدید آماده است») and never reload mid-edit or while outbox has unsynced items.

## Security (8 Real Core Layers + Restored v5.4 Policies)

1. HTTPS only + HSTS + strict CSP (zero external origins).
2. Argon2id passwords; server-CLI-only owner creation (`pnpm samaan:create-owner`); forced change on first admin-reset login.
3. Server-side per-project RBAC + role-escalation prevention.
4. **Single-Session Default:** 1 concurrent active session per user (new login warns/replaces old session) unless Owner grants `allow_multi_session = true` on that user.
5. Idle auto-lock (default 15 min, configurable) + manual lock + **offline unlock via 4–6 digit salted device PIN or WebAuthn Biometric/Passkey** (14-day offline window; revocable remotely).
6. Optional TOTP 2FA (works offline without SMS) + pluggable SMS/Email OTP adapters (OFF by default).
7. Login/registration rate limiting, honeypot + bundled local captcha, disposable email blocklist, `@mapnagroup.com` trusted badge.
8. Append-only `audit_log` + nightly `age`-encrypted Arvan Object Storage backups with monthly restore verification.

## Notification Hub (Modular 7-Channel Architecture)

- **Core Built-in (Active by default):** 1) In-App Notification Center + 2) PWA Web Push notifications.
- **Pluggable Adapters (OFF by default, server-proxied via `.env`):** 3) Email SMTP, 4) Iranian SMS Gateway, 5) Bale Bot API, 6) Eitaa Bot API, 7) Rubika Bot API.

## Optional External Integrations (OFF by default, server-proxied)

- AI Assistant (provider-agnostic OpenAI-compatible base URL & model configured in Admin, sensitive data masked before leaving server, plus 100% offline deterministic Layer 3).
- Auto Site Weather (Open-Meteo + Iran backup proxy, strictly OFF unless enabled per project).
