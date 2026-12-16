# 01 — Product Vision & Scope (v6.2)

## Vision

**SAMAAN (سمان — سامانه مدیریت انبارهای نیروگاهی)** is an offline-first, 100% modular
enterprise warehouse management system for power-plant construction sites. Designed from real
field experience by **Arash Zoghi (آرش ذوقی — کارشناس انبار تجهیزات)**, it replaces fragmented
site Excel workbooks (General, In-Transit, Detail, Liquidity) and automates QA-controlled
official forms while feeling as calm, fast, and refined as world-class desktop software.

## Target Scale & Environment

- Up to 10 concurrent users per project (2–3 heavy data-entry operators) with multi-project growth.
- Site desktop PCs (often low-end Windows, 4 GB RAM) and personal phones (Android & iOS PWA).
- Unreliable internet: must operate 100% smoothly on Iran's domestic network and fully offline.
- **Two Runtime Modes:**
  1. **Full Production / Local Mode:** Connected to SAMAAN API + PostgreSQL 16 (ArvanCloud) or embedded PGlite (local Windows dev).
  2. **Public Preview / Demo Mode (GitHub Pages):** Static frontend (`https://psloveGIT.github.io/SAMAAN/`) running on synthetic seed data + IndexedDB for instant mobile UI testing from anywhere.

## Tenancy Vocabulary (Use Exactly)

- **Organization (سازمان مجری):** Runs the site warehouse, e.g. MAPNA MD1 (`MD1`).
- **Project / Power Plant (پروژه / نیروگاه):** One plant, e.g. Neka Combined Cycle Power Plant (`NK`), with dynamic units (`GAS1`, `GAS2`, `STEAM1`, `Common`, `Substation`, plus future units).
- **Party (طرف حساب):** Per project, with roles: `client` (کارفرما), `consultant` (مشاور / دستگاه نظارت e.g. Moshanir), `supplier` (تأمین‌کننده / فروشنده), `manufacturer` (سازنده), `erection_contractor` (پیمانکار نصب), `transporter` (شرکت حمل), `operator` (بهره‌بردار), `other`.

## Core Daily Workflows (v1 Bulletproof Core — Phases 0–7)

1. **Auth & Membership:** Self-registration with approval workflow, invite links, `@mapnagroup.com` verified badge, single-session default (with owner override), offline PIN & Biometric unlock (see `docs/10-auth-registration.md`).
2. **In-Transit & Release Notes:** Register expected shipments and track overdue releases.
3. **Optional Pre-Entry Security Permit (Neka 2-Page Form):** Independent pre-arrival document (configurable/toggleable per project) that auto-populates the Arrival Notice.
4. **Arrival Notice (صورتجلسه ورود):** Vehicle, bill of lading, scale weight, packages (نگله), lot/expiry/cable metadata, photos.
5. **Temporary Entries (ورود موقت):** Lightweight standalone register for contractor tools and temporary equipment (no ledger clutter).
6. **Packages, Lots & Locations:** Packing lists, item lines, official MAPNA MD1 storage classes (`A`–`D`), 5-year spares ring-fencing, official QA labels (no QR) + operational QR labels (A4 sheets & thermal roll printers).
7. **OPI & Discrepancies:** OPI Invitation → OPI Minutes → MER, Transport Damage, DAOR, Discrepancy After OPI, M.N.F, Unidentified Items (`FQP02/03-03`), Replacement, and Re-supply Debt Tracker.
8. **Custody & Issuance:** Custody transfer to contractors (`GCV`) → Material Issue Voucher (`MIV`) supporting **both immediate 1-shot and multi-stage partial issuance** → Direct Consumption (`NSGCV`) → Internal Workshop Purchase / Surplus Request (`MR`).
9. **Returns & Balance:** Surplus Material Return (`SMR`) and Balance of Material Report (`BMR`).
10. **Purchase Request & Liquidity:** Project Purchase Request (`MD1EX-FQW15/01-05`, see `docs/11-form-purchase-request.md`) and Transport/Handling Liquidity (`Liq`, IRR with optional Toman display).
11. **Periodic QA Inspection & Official Forms:** One-click Word/Excel/PDF official QA forms and exact legacy 4-sheet Excel export.

## Modular Field Add-Ons (Phase 7.5) & Experimental (Phase 8)

All valuable productivity and field tools from v5.4 (Workspace & Team Hub, 16:30 Checklist, Rotation Shifts, 30-sec Phone Briefing, Crane/Peak Planner, Engineering Calculator, Site Slang Dictionary, Tarpaulin Pool, Preservation Cards, Smart AVL/Procurement Rules, 7-Channel Notification Adapters, Material Encyclopedia & 213 RAL) are preserved cleanly in `docs/12-field-addons.md` as zero-coupling Feature-Flag plugins — keeping v1 razor-sharp and uncluttered while preserving every single idea.

## Quality Bar

- Local search over 50,000 items returns in < 300 ms on a 4 GB RAM PC.
- First load < 4 s on 4G; repeat loads instant via PWA cache.
- Zero data loss offline; zero external CDN requests; 100% RTL/LTR parity.
