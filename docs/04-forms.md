# 04 — Official Form Engine & Labeling (v6.2)

## Core Principle

QA-controlled forms are NEVER redrawn approximately; SAMAAN **fills the original official Word/Excel template** directly, preserving exact layout, tables, headers, footnotes, and official spelling (e.g. `Realised Note No.`).

- Official QA forms NEVER include extra QR codes or altered logos unless `forms.qr_on_forms` is explicitly enabled per project (default **OFF**).

## Strict Label Separation (v6.2)

1. **Official QA Storage Label (`storage_label` — `FQP02/14-01` / NK `FQP02/16-01`):** Printed strictly per official QA template, **zero QR code** unless project flag enables it.
2. **Operational Warehouse QR Label (`qr_label`):** Clean operational sticker for fast yard/shelf scanning (code, description, location, lot/drum, QR code). Supports BOTH:
   - **A4 Sticker Sheets** (configurable grid, default 2×4 labels per A4 page).
   - **Thermal Roll Label Printers** (configurable sizes: `50×30 mm`, `70×50 mm`, `100×70 mm`, and custom mm; direct print or preview).
   - Compatible with both **phone camera QR/barcode scanner** and **office USB/Bluetooth HID barcode gun**.

## 3-Layer Template Resolution (First Match Wins)

1. Project template (e.g. `NK`) → 2. Organization template (`MD1`) → 3. Global default.
   Forms are always referenced by **`form_type` key**, never by printed code.

## Template Versioning & Immutable Snapshots

`form_templates`: `form_type`, `scope (project | organization | global)`, `scope_id`, `version`, `file_id (.docx/.xlsx)`, `printed_code`, `rows_per_page`, `field_map jsonb`, `signer_slots[]`, `checkboxes[]`, `effective_from`, `status (draft | active | retired)`.
Every rendered document stores `template_version_id` + data JSON snapshot so historical forms regenerate byte-for-byte identically.

## Placeholders, Pagination & Auto File Naming

- Word: `docxtemplater` (`{project_name}`, `{#lines}...{/lines}`, checkboxes `☒` / `☐`).
- Excel: `field_map` cell coordinates (`B4`) + line start row.
- Pagination: splits lines by `rows_per_page`, repeats header per page, pads blank rows, fills «صفحه X از Y».
- Dates printed Jalali (`1405/09/17`); technical codes stay Latin digits.
- Auto File Naming pattern (user-configurable): `{Project}_{Form}_{No}_{Date}.pdf` (e.g. `NK_MIV_0342_1405-09-17.pdf`).

## Authoring Workflow (Phase 5 Stop Point)

1. Owner places original files in git-ignored `samples/forms/general/` and `samples/forms/neka/`.
2. Builder generates placeholdered copies in `samples/forms/templated/` + field map + side-by-side comparison PDFs (original vs synthetic test fill).
3. Owner verifies visually in Word/Excel and uploads active versions via Admin «قالب فرم‌ها».
4. Automated repo tests use ONLY synthetic templates in `packages/forms/test/fixtures/`.

## Complete Form Catalog (v6.2 — Corrected Official Titles)

| form_type key           | Official Persian Name            | General Code (MD1)      | NK Override           | Key Notes / Differences                                                                                                   |
| ----------------------- | -------------------------------- | ----------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `guard_pre_entry`       | فرم دوبرگی مجوز ورود حراست       | —                       | NK-Guard-2P           | Optional per-project pre-arrival form; feeds `arrival_notice`                                                             |
| `arrival_notice`        | صورتجلسه ورود کالا                | `FQP02/15-01`           | `FQP02/15-01-02-NK`   | NK: security permit no., «نوع بسته‌بندی» replaces «شماره بسته», no «کاربرد کالا», signers Moshanir + client exec + security |
| `storage_label`         | برچسب انبارش کالا                 | `FQP02/14-01`           | `FQP02/16-01`         | NK adds Quantity, VENDOR, cable START/END; general has Drum no. (NO QR by default)                                        |
| `opi_invitation`        | دعوتنامه گشایش و بازرسی (OPI)    | `FQP02/02-03`           | `FQP02/02-03-NK`      | NK signers: client, supervision, MD1 procurement, supplier, erector                                                       |
| `opi_minutes`           | صورتجلسه OPI                     | `FQP02/06-03`           | `FQP02/06-03-NK`      | NK adds client signer                                                                                                     |
| `mer`                   | گزارش مغایرت حین OPI             | `FQP02/12-03`           | `FQP02/12-04-NK`      | General file has hard-coded «غرب کارون» → replace with `{project_name}`                                                   |
| `transport_damage`      | گزارش آسیب حین حمل               | `FQP02/01-03`           | —                     |                                                                                                                           |
| `unidentified_material` | **مواد و تجهیزات ناشناخته**      | `FQP02/03-03`           | —                     | Confirmed official title from MD1 archive                                                                                 |
| `mnf`                   | گزارش مواد یافت‌نشده (M.N.F)      | `FQP02/04-03`           | —                     | Shortage vs drawing / NCR                                                                                                 |
| `miv`                   | درخواست کالا از انبار و حواله     | `FQP02/05-03`           | —                     | Supports full & partial issue printouts                                                                                   |
| `inspection_checklist`  | چک‌لیست بازدید ادواری انبار       | `FQP02/07-03`           | —                     | 15 document + 20 physical items (keep official numbering as printed)                                                      |
| `smr`                   | فرم ارجاع مازاد (SMR)            | `FQP02/08-03`           | —                     |                                                                                                                           |
| `bmr`                   | گزارش موازنه و کنترل مصرف (BMR)  | `FQP02/09-03`           | —                     | Columns printed right-to-left                                                                                             |
| `replacement`           | فرم جایگزینی کالا (REP)           | `FQP02/10-03`           | Attach-18 (`20-17-F`) | Links to Re-supply Debt Tracker                                                                                           |
| `nsgcv`                 | رسید مصرف مستقیم کالا             | `FQP02/11-03`           | `FQP02/11-04-NK`      | NK label «انباردار / تحویل گیرنده»                                                                                        |
| `daor`                  | گزارش خسارت پس از OPI            | `FQP02/13-03`           | —                     | Tracks 15-day insurance notification window                                                                               |
| `discrepancy_after_opi` | گزارش مغایرت پس از OPI           | `FQP02/12-03` / `14-03` | `FQP02/14-04-NK`      | NK signers: client, supervision, erector, supplier, MD1                                                                   |
| `purchase_request`      | درخواست خرید کالای پروژه          | `MD1EX-FQW15/01-05`     | —                     | Full spec in `docs/11-form-purchase-request.md` (awaiting original .docx/.xlsx)                                           |
| `mr`                    | درخواست متریال / خرید داخلی (MR) | Internal / Parand       | —                     | Configurable per project                                                                                                  |
