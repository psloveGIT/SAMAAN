# SAMAAN v6.2 — Project Progress & Decisions Log

*(Read before every task. Update after every completed task.)*

## Current Phase
**Phase 0 — Ready to Start** (Foundation, Contract, Dual PGlite/Postgres, 4-Theme Liquid Glass Shell & CI/Pages Pipeline)

## Environment Status
- Local Workspace: `D:\SAMAAN-v6`
- GitHub Remote: `https://github.com/psloveGIT/SAMAAN.git` (Public — strict privacy guard active)
- Local Tools Verified: Node.js `v26.14.0`, `pnpm 12.28.0`, Git, ECC (`minimal` for Antigravity), Context7 MCP, Playwright MCP
- Windows Note: 64-bit PowerShell blocked by Group Policy → use `cmd.exe` / Node scripts only

## Done
- Complete v6.2 architecture audit & consolidation (docs `00` through `12` + 3 always-on ECC rules in `.agents/rules/`).

## Next
- **Phase 0 (Builder — Orchestrator Claude Opus 5.5 High):** Scaffold monorepo, `packages/shared`, Fastify + Drizzle (PGlite/Postgres), React + Vite PWA with 4 Equal-Halo Liquid Glass themes, shared UI primitives, CI privacy guard, GitHub Pages Demo Mode, and Playwright zero-external-origin test.
- **Phase 0 Gate:** Independent audit by `Gemini 4 Neon` + verification in `cmd.exe`.

## Known Issues
- None (clean slate).

## Proposals (Waiting for Owner)
- None.

## Decisions Log
- **1405/09/17 (v6.0):** Adopted clean from-scratch offline-first architecture with PostgreSQL + append-only stock ledger + 3-layer QA form engine.
- **1405/09/17 (v6.1):** Added self-registration with approval, invites, server-CLI owner provisioning, and Purchase Request (`MD1EX-FQW15/01-05`).
- **1405/09/18 (v6.2 — Locked):**
  - Switched to unified single-folder 3-role workflow in Antigravity (Builder: Opus 5.5 High, Auditor: Gemini 4 Neon, Tester: Vitest/Playwright).
  - Fixed 7 domain/architecture gaps: separated `stock_lots` from `materials`; split `miv_requests` & `miv_issues` (1-shot + partial issuance); added optional Neka 2-page `guard_pre_entries`; added lightweight `temporary_entries` list; added `mr` & `resupply_obligations`; confirmed `FQP02/03-03` title («مواد و تجهیزات ناشناخته»); separated official QA labels (no QR) from operational A4 + Thermal Roll QR labels.
  - Restored v5.4 security & field essentials: single-session default + owner override, `@mapnagroup.com` badge, offline PIN/Biometric unlock, MAPNA ⇄ TUGA dual storage class translator, 5-year spares ring-fencing, 7-channel modular notification hub.
  - Locked `docs/06-design-system.md`: 4 Equal-Halo Liquid Glass themes (`white-blue` with vivid soft blue, `navy-gold`, `black-silver`, `green-orange`), Sunlight High-Contrast, Eye-Care Blue-Light filter, Adaptive Glass Power Cube SVG icon.
  - Locked infrastructure: Local dev via zero-install **PGlite**; production on ArvanCloud **2 vCPU / 4 GB RAM / 30 GB SSD / Ubuntu 24.04 LTS** + Arvan Object Storage backups; public GitHub Pages Demo Mode at `https://psloveGIT.github.io/SAMAAN/`.
  - Preserved all v5.4 productivity & field tools cleanly as zero-coupling Phase 7.5 plugins in `docs/12-field-addons.md`.
