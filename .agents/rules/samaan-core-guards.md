---

## trigger: always_on

# SAMAAN v6.2 — Core Architecture, Modularity & Security Guards

1. **Zero-Coupling Plugin Registry:**
   - Every optional workflow (Neka 2-page security pre-entry, thermal roll printer, auto-weather, AI assistant, notification channels, Phase 7.5 field add-ons) MUST register via `FeatureFlags` / module registry so disabling or deleting it never breaks core builds or data.
2. **Ledger & Data Integrity:**
   - Stock balances change ONLY via posted `stock_moves` (append-only). Reversals are compensating documents; posted documents are immutable.
   - Use `numeric` in Postgres and `decimal.js` in TypeScript for quantities, weights, mm dimensions, and IRR money.
   - Lot-level attributes (`expiry_date`, `batch_no`, `heat_no`, `drum_no`, `cable_start`, `cable_end`, `bare_copper_weight_kg`, `msds_file_id`) live on `stock_lots` / `package_lines`, NEVER on the `materials` item master.
3. **Iran-First / Offline-First / Public Repo Safety:**
   - Zero network requests to external origins at runtime (enforced by Playwright E2E test).
   - Never commit `samples/`, `.env`, real company spreadsheets, or real personnel contact details to the public GitHub repository.
   - Keep `apps/api` compatible with both **PGlite** (local dev without installing Postgres) and **PostgreSQL 16** (ArvanCloud production) via Drizzle ORM.
   - Keep `apps/web` compatible with static **GitHub Pages Demo Mode** (`base: '/SAMAAN/'` on GitHub Actions) using synthetic seed data only.
4. **Windows Workstation Compatibility:**
   - Never invoke 64-bit Windows PowerShell (blocked by Group Policy). Use Node scripts or `cmd.exe` commands only.
   - Avoid native C++ build dependencies on Node v26 Windows when pure-JS/WASM or prebuilt-binary alternatives exist (e.g., `@node-rs/argon2` or `argon2` prebuild check; verify clean `pnpm install` on Node 26 Windows).

## Locked GapGPT AI Routing & Guardrails (Direct-Iran Verified)

5. **Banned Models (NEVER Use):**
   - NEVER use `gpt-5-nano` (empty output), `typesafe/jev-1.14` (HTTP 400), `qwen3-coder` (21.4% uptime), or `deepseek-v4-flash-vision-exp` (42s latency & incomplete reasoning on direct Iran internet).
6. **Single Source of Truth (`@samaan/shared`):**
   - ALWAYS import model IDs, base URLs (`https://api.gapgpt.app/v1` / Iran fallback `https://api.gapgpt.ir/v1`), and token defaults from `SAMAAN_AI_LOCKED_CONFIG` in `@samaan/shared` — NEVER hardcode ad-hoc model strings anywhere in `apps/api` or `apps/web`.
7. **Prose-Only Constraint for `claude-haiku-5-5`:**
   - NEVER use `claude-haiku-5-5` for connection health-check pings or raw strict JSON extraction; reserve it strictly for prose-only bilingual MER/DAOR/QA drafting (`proseOnly: true`).
8. **Reasoning Model Token Floor & Content Safety:**
   - ALWAYS enforce `max_tokens >= 2500` (`4096` for `deepseek-reasoner`, with no `temperature` override) on reasoning models (`deepseek-reasoner`, `gapgpt-deepseek-v4.1-flash`) and NEVER substitute `reasoning_content` for final `content`.
9. **Deterministic Engineering & Ledger Boundary:**
   - NEVER delegate deterministic engineering tables (`gland_tables`, `pipe_dn_inch`, `copper_weight`) or warehouse inventory/MTO ledger math (`inventory_ledger`, `mto_balance_math`) to AI — these remain strictly in the Layer 3 offline deterministic engine.
