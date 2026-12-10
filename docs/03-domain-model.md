# 03 — Domain Model & Stock Ledger (v6.2)

## Global Conventions (Every Operational Table)

`id` UUIDv7, `project_id` (except global tables), `created_at/by`, `updated_at/by`,
`version` int, `deleted_at` (soft delete for master data only), `change_seq` bigint.

- Quantities: `numeric(18,3)`
- Weights (kg): `numeric(14,3)`
- Dimensions (**always stored in mm**): `numeric(10,1)`
- Money (IRR): `numeric(18,0)`
- Every searchable code column has a companion `*_norm` column (normalized Latin digits, `ي→ی`, `ك→ک`, trimmed).

---

## 1. Auth, Tenancy & Master Data

- `users`, `project_memberships`, `registration_requests`, `invites`, `otp_codes`, `password_reset_codes`, `sessions`, `devices`, `auth_events` (full spec in `docs/10-auth-registration.md`, including `allow_multi_session`, `trusted_email_badge`, `webauthn_credentials`).
- `organizations` (code, name_fa, name_en, logo_file_id)
- `projects` (organization_id, code e.g. `NK`, name_fa, name_en, status: `active | archived_readonly`, settings jsonb, feature_flags jsonb, geo_lat/lon optional, procurement_limits jsonb)
- `parties` (project_id, name_fa, name_en, short_code, roles[]) + `party_aliases`
- `contracts` (party_id, contract_no, purchase_request_no, purchase_package_no, title, buyer: `tehran_procurement | site_admin | contractor`)
- Project topology: `units` (GAS1, GAS2, STEAM1, Common, Substation…), `islands` (GTG, STG, BOP…), `systems`, `subsystems`, `disciplines` — each with code, names, sort_order, and `*_aliases`.
- `warehouses` (code, name, type: `open_yard | covered_shed | closed_store | climate_room | paint_chemical_room | container`)
- `locations` (warehouse_id, parent_id, code free-form e.g. `W2`, `W3`, `CF-20-B4`, `CH-0`, `S/SS`, `CR`, level_label, **storage_class_mapna** `A | B | C | D`, **storage_class_tuga** `Level_D | Level_C | Level_B | Level_A` [auto-mapped & explicit], capacity_notes, active)
  - **Built-in Dual Storage Class Translator (`packages/shared`):**
    - MAPNA Class A (Open Yard / محوطه باز) ⇄ TUGA Level D
    - MAPNA Class B (Covered Shed / سوله سرپوشیده) ⇄ TUGA Level C
    - MAPNA Class C (Closed Warehouse / انبار بسته) ⇄ TUGA Level B
    - MAPNA Class D (Climate-Controlled / اتاق اقلیم کنترل‌شده) ⇄ TUGA Level A
- `uoms` (code, name_fa, name_en, decimals) + `uom_aliases` (`EA`, `PCS`, `عدد`, `M`, `KG`, `SET`…)
- `signer_slots` (project_id, form_type, slot_key, person_name_fa, person_name_en, title_fa, title_en, active)

---

## 2. Materials, Lots & Packaging (v6.2 Fixed Lot Separation)

- `materials` (Item Master — **NO lot/expiry/drum fields here!**):
  `description_en`, `description_fa`, `technical_info_size`, `uom_id`, `tag_no`, `code_no`, `kks`, `drawing_no`, `type_no`, `position_no`, `material_grade`, `system_id`, `subsystem_id`, `unit_id`, `island_id`, `contract_id`, `package_item_no`, `required_storage_class_mapna`, `is_cable`, `is_bare_copper_earthing`, `is_5yr_spare` (**5-Year Spares Ring-Fencing flag**), `is_first_filling`, `hazardous`, `flammable`, `perishable`, `preservation_required`, `msds_file_id`.
- `shipments` (در راه): `supplier_id`, `contract_id`, `origin`, `transporter_id`, `bill_of_lading_no`, `vehicle_type`, `vehicle_plate`, `driver_name`, `scale_weight_kg`, `expected_date`, `status: planned | in_transit | arrived | cancelled`.
- `release_notes` (`release_no`, `date`) ← many-to-many with `shipments`.
- **`guard_pre_entries`** (پیش‌سند مستقل دوبرگی حراست — optional per project, enabled for NK):
  `permit_no`, `permit_date`, `shipment_id` (optional), `vehicle_plate`, `driver_name`, `bill_of_lading_no`, `carrier_name`, `package_count_declared`, `gross_weight_declared_kg`, `security_officer_name`, `attachments[]`, `status: draft | verified | converted_to_arrival`, `linked_arrival_id`.
  _Workflow:_ Creating an Arrival Notice from a verified `guard_pre_entry` auto-fills all header & attachment fields cleanly.
- **`temporary_entries`** (ورود موقت — lightweight standalone register, NO stock ledger effect):
  `entry_no`, `guard_permit_no`, `entry_date`, `party_id` (contractor/visitor), `description`, `serial_or_plate`, `qty_text`, `expected_return_date` (optional), `exited_at` (nullable), `status: inside_site | exited`, `remarks`.
- `arrivals` (صورتجلسه ورود): `guard_pre_entry_id` (optional), `shipment_id`, `arrival_notice_no`, `date`, `entry_type: permanent | temporary`, `usage: project | site_equipment | general`, `security_permit_no`, `unloading_place`, `remarks`.
- `packages` (نگله): `arrival_id`, `packing_list_no`, `package_no`, `packaging_type`, `length_mm`, `width_mm`, `height_mm`, `net_kg`, `gross_kg`, `package_count`, `location_id`, `status: unopened | opi_scheduled | opened | closed`. _(Weight is strictly per package; shipment-level total is stored on `shipments`.)_
- `package_lines` + **`stock_lots`** (Lot/Batch/Drum-level attributes):
  `package_id`, `material_id`, `item_no`, `qty_on_packing_list`, `lot_id` → `stock_lots`:
  `batch_no`, `heat_no` (for 3-second QC recall), `manufacture_date`, `expiry_date` (paint/chemical/perishable alerts), `drum_no`, `cable_start_m`, `cable_end_m`, `bare_copper_weight_kg` (for weight-based bare copper earthing control), `msds_file_id` (lot override), `qc_status: ok | quarantine | recalled`.

---

## 3. Operational Documents

Lifecycle: `draft → submitted → posted` (`posted` is immutable; corrections use `reversal_of`).

| type key                | name (FA)                                     | key fields & v6.2 upgrades                                                                                                                                                             |
| ----------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard_pre_entry`       | مجوز پیش‌ورود حراست (دوبرگی)                   | Standalone optional pre-arrival doc; converts 1-click into `arrival`                                                                                                                   |
| `arrival`               | صورتجلسه ورود (AN)                            | Links to `guard_pre_entry`, `shipment`, `packages`, `package_lines`                                                                                                                    |
| `opi_invitation`        | دعوتنامه OPI                                  | place, date, time (24h), lines(`package_line`)                                                                                                                                         |
| `opi_minutes`           | صورتجلسه OPI                                  | invitation_id, result: `clean                                                                                                                                                          | with_mer`, mer_id, lines(received, damaged)                                             |
| `mer`                   | گزارش مغایرت حین OPI                          | opi_id, lines(pkg_qty, recv_qty, discrepant_qty, type), links to `resupply_obligations`                                                                                                |
| `transport_damage`      | آسیب حین حمل                                  | country_of_origin, lines(damage, rejected/repair)                                                                                                                                      |
| `daor`                  | خسارت پس از OPI                               | discovered_on, damage_category, remedial_action, action_by, insurance_claimed (15-day alert)                                                                                           |
| `discrepancy_after_opi` | مغایرت پس از OPI                              | unit, type_no, drawing_no, position_no, component, manufacturer, remedial, action_by                                                                                                   |
| `unidentified_material` | مواد و تجهیزات ناشناخته (`FQP02/03-03`)       | location, photos, suspected_party, disposition status                                                                                                                                  |
| `mnf`                   | M.N.F                                         | ncr_no, reason, cost_bearer, lines(dwg_qty, ras_qty, difference)                                                                                                                       |
| `replacement`           | جایگزینی (REP)                                | urgency, lines_out[], lines_in[], reason, re-supply by, cost by → auto-tracks in `resupply_obligations`                                                                                |
| `gcv`                   | تحویل به پیمانکار (GCV)                       | contractor_id, lines (moves custody `org → contractor`)                                                                                                                                |
| `miv_request`           | درخواست کالا / حواله (MIV Header)              | contractor_id, requester, unit/system, `issuance_mode: full                                                                                                                            | partial`, status: `draft                                                                | approved | partially_issued | closed`, lines(`material_id`, `requested_qty`, `issued_qty_total`). **Warning (non-blocking) if item has `is_5yr_spare = true`.** |
| `miv_issue`             | تحویل واقعی حواله (MIV Issue Event)           | `miv_request_id`, `issue_seq` (1, 2, 3…), `issue_date`, `receiver_name`, lines(`miv_request_line_id`, `package_id`, `lot_id`, `location_id`, `issued_qty`, `source_custody: contractor | org`). *For 1-shot MIV, a single button posts `miv_request`+`miv_issue #1` atomically.* |
| `mr`                    | درخواست خرید داخلی / متریال کارگاه (MR)       | Internal site procurement & surplus requisition (e.g. Parand warehouse); links to arrival/nsgcv                                                                                        |
| `smr`                   | ارجاع مازاد (SMR)                             | contractor_id, release_note_no, lines(returned_qty, reason, condition)                                                                                                                 |
| `nsgcv`                 | رسید مصرف مستقیم                              | buyer, bill_of_lading_no, lines (no stock move)                                                                                                                                        |
| `purchase_request`      | درخواست خرید کالای پروژه (`MD1EX-FQW15/01-05`) | Full spec in `docs/11-form-purchase-request.md` (no stock move)                                                                                                                        |
| `location_move`         | جابه‌جایی لوکیشن                               | from_location_id, to_location_id, lines (checks storage class mismatch warning!)                                                                                                       |
| `stock_count`           | شمارش انبارگردانی                             | counted vs book; posting requires supervisor+ approval                                                                                                                                 |
| `liquidity`             | نقدینگی حمل و تخلیه                           | liq_no, date, payee, cost_type, amount_irr, shipment_links, status                                                                                                                     |
| `inspection`            | بازدید ادواری انبار (`FQP02/07-03`)           | checklist_version, 15 doc + 20 physical items, team                                                                                                                                    |
| `storage_label`         | برچسب انبارش / QR                             | Print job (official QA label OR operational QR thermal/A4 label; no stock move)                                                                                                        |

- **`resupply_obligations` (دفتر پیگیری بدهی تأمین مجدد):** Links to `mer` / `daor` / `replacement` / `mnf`; tracks obligated party, qty owed, qty received back, due date, and status (`open | partial | settled`) so contractor/supplier debts are never forgotten.
- **BMR** is a computed **Report** (not a document): Received, Delivered (GCV/MIV), Returned (SMR), MTO, and Erected quantities per contractor/system/material (`bmr_mto_entries` editable table).

---

## 4. Append-Only Stock Ledger (`stock_moves`)

Columns: `project_id`, `document_type`, `document_id`, `line_id`, `material_id`, `package_id`, `lot_id`, `location_id`, `custody` (`org | contractor:<party_id> | site_installed:<party_id>`), `bucket` (`unopened | good | quarantine`), `qty` (+/− numeric), `posted_at`, `posted_by`, `reversal_of`.
Materialized `stock_balances` is updated in the same DB transaction for instant queries.

### Default Posting Rules (`posting_rules` per project)

| Document                                                                                                                                       | Stock Ledger Moves                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `arrival` posted                                                                                                                               | `+PL qty` → `org / unopened` at package location                                    |
| `opi_minutes` posted                                                                                                                           | `−PL qty` `org / unopened`; `+good` → `org / good`; `+damaged` → `org / quarantine` |
| `gcv` posted                                                                                                                                   | `−org / good`; `+contractor:<id> / good`                                            |
| `miv_issue` posted                                                                                                                             | `−(contractor:<id> or org) / good` at location/lot; `+site_installed:<id> / good`   |
| `smr` posted                                                                                                                                   | `−site_installed:<id> / good`; `+org / good` (or `org / quarantine`)                |
| `location_move` posted                                                                                                                         | `−from_location`; `+to_location` (same custody/bucket/lot)                          |
| `stock_count` approved                                                                                                                         | `±diff` to counted custody/bucket/location/lot                                      |
| `replacement` posted                                                                                                                           | out lines `−`; in lines `+` (configurable)                                          |
| `guard_pre_entry`, `temporary_entries`, `mr`, `purchase_request`, `nsgcv`, `liquidity`, `inspection`, `unidentified_material`, `storage_label` | No stock move                                                                       |

## 5. Hard Validations

- No posting may create a negative balance in any `(project, material, location, custody, bucket)` tuple.
- Cumulative `miv_issue` qty on a line cannot exceed `miv_request` qty (unless supervisor overrides with reason).
- `gross_kg >= net_kg` (overridable warning with reason).
- Storage class mismatch (e.g. placing a MAPNA Class D / TUGA Level A item into Class A / Level D Open Yard) triggers a clear warning (overridable with reason).
- Issuing a `is_5yr_spare = true` item triggers a clear non-blocking warning requiring confirmation.
- Document numbers unique per `(project_id, doc_type)` (+ `supplier_id` when configured, e.g. `PS-NK-001`).

## 6. Attachments & Audit

- `files` (`sha256`, `mime`, `size`, `original_name`, `thumbnail_id`) + `file_links` (`entity_type`, `entity_id`, `kind`: `photo | bill_of_lading | packing_list | signed_form | guard_permit | msds | other`).
- `audit_log` (append-only): `actor_id`, `device_id`, `command_id`, `entity`, `before_json`, `after_json`, `created_at`.
