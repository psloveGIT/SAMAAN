# 11 — Form: Project Purchase Request (`MD1EX-FQW15/01-05`) (v6.2)

- **Form Type Key:** `purchase_request` | **Printed Code:** `MD1EX-FQW15/01-05` (referenced in inspection checklist as `FQW15-01`).
- **Scope:** Organization template (`MD1`), reusable across all MD1 projects (overridable per project).
- **Stock Effect:** None.
- **Lifecycle:** `draft → submitted → approved | not_approved → purchased → received` (links directly to subsequent `arrival`, `nsgcv`, `mr`, or `release_note`).

## Header Fields

- `request_no`, `request_date` (Jalali), `strategy_code` (e.g. `NK-FOS-1-R00`; per-project autocomplete), `has_attachment` (دارد / ندارد), `urgency` (فوری / عادی), addressed to «مدیریت محترم پروژه», `unit / island / system`.

## Basis of Supply (Mutually Exclusive Radio)

- **الف:** Not foreseen in contract; supply responsibility = `{party}`.
- **ب:** Foreseen in article `{n}` of `{agreement | special_conditions | general_conditions}` of contract `{contract_no}` with `{party}`; responsibility = `MD1 | contractor`.
- **ج:** Other — free text.

## Request Lines Table («درخواست خرید»)

Row, Material Code (`کد کالا`), Description (`شرح`), Technical Specs (`مشخصات فنی`), Qty, UOM, Estimated Budget IRR (`بودجه برآوردی ریال` — optional Toman helper), Usage (`مورد مصرف`), Delivered Qty + QC/HSE Confirmation (required for local site purchase; skipped when a Release Note exists).

## Smart Procurement Threshold Awareness (Configurable Data — No Raw PDFs)

- Each project stores its structured `procurement_limits` JSON (e.g. Project Manager purchase ceiling in IRR).
- SAMAAN automatically sums line estimated budgets and clearly indicates whether Signer #8 (**Deputy Project Manager**) is required or waived within the Project Manager's purchase limit.

## 8 Signer Slots (Names from `signer_slots`, Signature Area Blank)

1. Requesting Unit Supervisor (سرپرست واحد درخواست‌کننده)
2. Equipment Supply Supervisor (سرپرست تأمین تجهیزات)
3. Receiver / Storekeeper (تحویل‌گیرنده / انباردار — stamp & signature)
4. Contractor / Supplier Site Supervisor (consent that full cost + overhead are charged to `{party}` + remarks)
5. Technical Office / HSE / QC Supervisor
6. Finance & Admin Supervisor
7. Project Manager (Approve / Not Approve checkboxes + Cost Center `مرکز هزینه`)
8. Deputy Project Manager (auto-indicated based on project purchase ceiling)

**Distribution Footer:** 1- مالی اقتصادی | 2- تأمین تجهیزات | 3- تأمین تجهیزات پروژه. Exact footnotes preserved when original `.docx`/`.xlsx` template is uploaded.
