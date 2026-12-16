# 12 — Modular Field Add-Ons & Plugins (Phase 7.5 & 8) (v6.2)

**Zero-Coupling Guarantee:** Every module below is registered in `packages/shared/featureFlags.ts` as an independent plugin (`canRemoveSafely: true`). Turning any module OFF completely hides its routes, sidebar items, widgets, and alerts without affecting the v1 core warehouse ledger or database.

3 one-click project presets are provided:

- **ساده (Simple):** Core Receiving, Inventory, OPI, GCV, MIV, SMR, BMR, Forms.
- **استاندارد نیروگاهی (Standard — Default for NK):** Core + Neka 2-Page Guard Pre-Entry, Thermal Labels, Re-supply Debt Tracker, Workspace Hub, Engineering Calculator, Preservation/Climate Logbook.
- **پیشرفته کامل (Full):** All Phase 7.5 modules enabled (+ optional Phase 8 experimental flags).

---

## Phase 7.5 — High-Value Field Plugins (Preserved from v5.4)

### 1. Workspace & Site Team Hub (`workspace.*`)

- **Draggable Dashboard Widgets + Multi-Tab + Split View + Zen Focus Mode + Catch-Me-Up Card** (summary after rotation leave).
- **30-Second Phone Briefing inside `Ctrl+K`:** Type any KKS/Tag/MIV/MR code → instant card showing `MTO | Received | Issued | In-Stock + Location | Shortage + In-Transit` + 1-click copy formatted for Eitaa/Bale.
- **Daily Checklist & 16:30 End-of-Day Smart Rollover:** Card / Excel-Table / Kanban views, Undo bar, automatic carryover of unfinished items to tomorrow with carryover counter.
- **3-Second Team Dispatch:** Quick task/help call-out respecting colleague's **Rotation Leave & Quiet Hours (DND)** with explicit amber override warning.
- **Rotation Shifts (24/7, 24/6 + 1 Travel Day) & Non-Rotation Schedule:** Shift handover logbook + crew overtime & night-unloading log.
- **Crane & Forklift Booking Board + 7-Day Unloading Peak Radar:** Tonnage threshold coloring (Green / Amber / Red) preventing yard bottlenecks.
- **Notice Board with Explicit Read Receipts (`shortName`) & Site Tool/Key Lending Log.**

### 2. Offline Deterministic Engineering Tools (`tools.engineering`)

- **Zero-AI Engineering Calculator:** Exact deterministic tables for Pipe `Inch ⇄ DN`, Cable Gland `M25 ⇄ PG16/PG21 & 3/4" NPT`, Bare Copper Earthing `mm² → kg/km` (incl. `240 mm² = 2136 kg/km`), Pipe/Plate weight, and CBM truck selector.
- **Bilingual Site Slang & Synonym Dictionary (`Site Slang`):** Offline search mapping Persian workshop slang to English engineering terms (e.g. «مهره ماسوره» ↔ Union, «گلند» ↔ Cable Gland, «لرزه‌گیر» ↔ Expansion Joint).
- **Power-Plant Acronym & Glossary Decoder:** Hover/tap tooltips for `OPI, MIV, SMR, MER, DAOR, BMR, MNF, GCV, KKS, RF, RTJ, WN, SO, Sch, IP66, Ex-d, HRSG, BOP, FAT, SAT`.

### 3. Yard & Preservation Field Trackers (`yard.*`)

- **Unidentified Returns Triage Queue:** Stage abandoned contractor returns from site before issuing formal `SMR` or `FQP02/03-03`.
- **Protective Tarpaulin & Cover Pool (`5-state lifecycle`):** Track tarpaulins (In-Store → Assigned to Package → Torn/Needs Repair → Retired) so expensive covers don't vanish in the yard.
- **Climate & Humidity QA Logbook:** Separate daily 10-second logbooks for **Paint Room**, **Instrumentation Room**, and **Electrode Room** with automatic monthly QA printable charts & high-humidity alerts (>40% sensitive Class D / >60% general).
- **Equipment Preservation Cards & Warehouse Facility Maintenance Log.**
- **Master Pallet Consolidation:** Group loose small boxes onto one mother pallet under a single operational QR code.
- **Heavy-Lift & Rigging Quick-Card** (lifting points photo, center of gravity, crane capacity needed) + **Outbound Packing List Generator** (for off-site repair or inter-plant transfers).

### 4. Supply Chain Intelligence & QA Audit Readiness (`control.*`)

- **Critical-Path Installation Radar** (link structural steel Piece Marks / tonnage shortages to foundation readiness dates + WBS weighted progress).
- **Contractor Material Discipline Scorecard & Carrier/Packaging Scorecard.**
- **Structured Procurement Rules & Smart AVL (No Raw PDFs):** Project-level structured vendor list + approval limit checks integrated directly into `purchase_request`.
- **Paint & Consumables Net Order Calculator** (`Manufacturer Est. vs Contractor Est. vs Current Stock = Net Order` with RAL & Thinner pairing).
- **Internal Audit Readiness Pack (`MD1EX-QW14-02`)** & **Calibration Lab Registry (`ISIRI` accreditation + `MD1EX-FQP01/02` defect form)**.
- **Documents, O&M Manuals & Media Vault** (lock original manuals, share scanned PDFs with contractors, DCC handover report) + **PAC & Contractor Final Settlement Cockpit**.

### 5. Material Visual Encyclopedia (`knowledge.encyclopedia`)

- Illustrated offline guide for valves, flanges, fittings, gaskets, fasteners, electrical/instrumentation gear, **213 RAL Color Swatch Reference**, Visual Shape Finder for junior storekeepers, and **Lessons Learned Playbook**.

### 6. Extended 7-Channel Notification Adapters (`notifications.channels`)

- Server-proxied, OFF-by-default plugins for **Bale**, **Eitaa**, **Rubika**, **Iranian SMS**, and **SMTP Email** (core In-App + Web Push are already built into v1).

---

## Phase 8 — Experimental & Luxury Plugins (Strictly Behind Flags, OFF by Default)

- **Server-Proxied AI Warehouse Copilot (`Alt+A`):** Provider-agnostic (any OpenAI-compatible URL/model configured in Admin, sensitive fields masked before leaving server) + 100% offline Layer 3 deterministic engine.
- **Auto Site Weather Widget:** Open-Meteo + Iran backup proxy with storm/wind (>45 km/h) & dew-point alerts.
- **3D Parametric Warehouse Map (Three.js / GLB viewer)** built from real plant layouts (e.g. Neka unified Paint+Chemical room inside S/SS shed).
- **Camera RAL Color Matcher**, **AI Visual Counting**, and **Web NFC Tagging**.

### Locked GapGPT AI Routing Table (Direct-Iran Verified — `@samaan/shared`)

All server-proxied AI calls MUST import endpoints and model IDs from `SAMAAN_AI_LOCKED_CONFIG` (`packages/shared/src/aiConfig.ts`; primary `https://api.gapgpt.app/v1`, Iran fallback `https://api.gapgpt.ir/v1`, OFF by default):

| Route Key               | Primary Model          | Fallback Model               | Limits / Notes                                                                               |
| ----------------------- | ---------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| `copilot_default`       | `gpt-6-luna`           | `gapgpt-gemma-26b-a4b`       | `maxTokens: 1500`, `temperature: 0.1`                                                        |
| `health_check_and_json` | `gpt-6-luna`           | `gapgpt-gemma-26b-a4b`       | `maxTokens: 1000`, `temperature: 0`                                                          |
| `formal_qa_writer`      | `claude-haiku-5-5`     | `gpt-6-luna`                 | `maxTokens: 1500`, `temperature: 0.2`, `proseOnly: true` (MER/DAOR/QA drafting only)         |
| `iran_backup_and_light` | `gapgpt-gemma-26b-a4b` | `gapgpt-deepseek-v4.1-flash` | `maxTokens: 2500`, `temperature: 0.1`                                                        |
| `deep_mto_reasoning`    | `deepseek-reasoner`    | `gpt-6-luna`                 | `maxTokens: 4096` (no `temperature` override; never return `reasoning_content` as `content`) |
| `vision_routine`        | `gemini-2.5-flash`     | `gemini-3.8-flash`           | `maxTokens: 2500`, `temperature: 0.1`                                                        |
| `vision_heavy_ocr`      | `gemini-3.8-flash`     | `gemini-2.5-flash`           | `maxTokens: 3000`, `temperature: 0.1`                                                        |
| `stt_voice`             | `gapgpt/whisper-1`     | —                            | `language: "fa"`                                                                             |
| `tts_briefing`          | `gemini-3.8-flash-tts` | —                            | `voice: "alloy"`                                                                             |
| `semantic_embedding`    | `gemini-embedding-2`   | —                            | `dimensions: 3072`                                                                           |

- **Banned Models:** `gpt-5-nano`, `typesafe/jev-1.14`, `qwen3-coder`, `deepseek-v4-flash-vision-exp`.
- **Deterministic-Only (Never AI):** `gland_tables`, `pipe_dn_inch`, `copper_weight`, `inventory_ledger`, `mto_balance_math`.
