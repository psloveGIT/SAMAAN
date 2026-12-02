# Stage 3B — Operational Forms, Search & Analytics Performance Plan (v2.27.1)

Eliminate multi-second UI freezes and stuck `"در حال بارگذاری..."` states across all operational forms and Global Search for 25,000+ record datasets, remove the artificial 1,000-row Stocktake cap, replace full-dataset client selection with lightweight server ID/filter selection + print-batch guards, and align Dashboard vs. Transit arrived counters — with **zero changes to existing PostgreSQL tables, columns, or record data models**.

> [!IMPORTANT]
> **Hard Guardrails Confirmed**
> - **Zero Schema / Data-Model Changes**: No PostgreSQL tables, columns, or record schemas will be altered, dropped, or restructured.
> - **Surgical Reuse Over Rewrites**: All upgrades reuse shared server-paginated query helpers, the shared Detailed Item Picker, and an upgraded server-paginated General Equipment Picker rather than rewriting untouched JSX across large operational forms.
> - **Offline Fallback Preserved**: Every upgraded endpoint maintains parity in the browser offline engine when genuinely offline.

---

## 1. Concise Audit of Operational, Search & Dashboard Views

Audit of the live codebase against the 26,327-record production profile (`21,775` detailed, `2,117` general, `674` transit):

### A. Severe Bottlenecks & Bugs (Unpaginated Full-Dataset Payloads, Stuck Loading, or Hard Caps)

| View / Module | Root Cause Found in Codebase | Measured Impact / Symptom |
| :--- | :--- | :--- |
| **Material Estimation (MTO)** | `GET /api/estimations` serializes **all 21,775 Detailed rows (including full base64 images)**; client runs an `O(N × M)` `useMemo` across all 21,775 rows to compute actuals and build template dropdowns; missing `AbortController` and retryable error state. | Multi-second freeze, 20s timeout / silent failure, stuck on `"در حال بارگذاری..."`. |
| **Substitution Form** | `GET /api/substitutions` serializes **all 21,775 Detailed rows + all 2,117 General rows (with base64 images)** on mount, saturating Express and the browser while Step 1 & Step 2 pickers simultaneously fetch `/api/detailed`. Step 1 & Step 2 also share the same picker component without distinct `key`, `AbortController`, or retryable error state. | Step 2 (Section B) gets stuck indefinitely on `"در حال بارگذاری..."` (including with 0 Section A rows selected). |
| **Material Balance (BMR)** | On mount, calls `GET /api/estimations` (pulling **all 21,775 Detailed rows** just to read MTO list) **plus** `GET /api/general?page=1&pageSize=10000` (pulling **all 2,117 General rows**). | Root cause of the **10.78s `UI_FREEZE`** logged in `balance`. |
| **GCV Warehouse Receipt** | Picker table is already server-paginated, **but** `GET /api/gcv` still downloads **all 21,775 Detailed rows + all 2,117 General rows (with base64 images)** on every load/refresh just for header autofill and document preview lookups. | Root cause of the **5.76s `UI_FREEZE`** logged in `gcv`. |
| **SMR Material Return** | Picker table is already server-paginated, **but** `GET /api/miv` downloads **all 21,775 Detailed rows + all 2,117 General rows (with base64 images)** on mount. | Root cause of the **5.47s `UI_FREEZE`** logged in `smr`. |
| **MIV Material Issue** | Client already requests `/api/miv?compact=1&limit=150` and uses a server-paginated picker, **but** server `GET /api/miv` completely ignores `compact=1` and still returns **all 21,775 Detailed rows + all 2,117 General rows (with base64 images)**. | Heavy initial payload and main-thread JSON parse stall despite client compact intent. |
| **OPI Minutes & OSDR/MER** | `GET /api/opi-minutes` downloads **all 21,775 Detailed rows + all 2,117 General rows (with base64 images)** upfront, even though rows are only needed for the single open invitation the user clicks. | Massive mount payload and memory pressure. |
| **Stocktake & Periodic Inspection** | Hardcodes `pageSize=1000` on `GET /api/detailed`, filters stocktake status client-side on only those first 1,000 rows, paginates client-side, and computes `"۰ از ۱٬۰۰۰ قلم"` instead of the real dataset total. | Artificial 1,000-row cap hides 20,775+ items and misreports counted totals. |

### B. Moderate / Partial Bottlenecks (Unused Heavy Payloads, Client-Side General Picker, Heavy Select-All, or Unpaginated Search)

| View / Module | Root Cause Found in Codebase | Measured Impact / Symptom |
| :--- | :--- | :--- |
| **OPI Invitation** | `GET /api/opi` downloads **all 21,775 Detailed rows** (completely unused in the view!) + **all 2,117 General rows (with base64 images)**; General Equipment Picker filters and paginates all general rows in browser memory. | Unnecessary 20MB+ payload on mount; client-side filter lag on large projects. |
| **Site Entry Minutes** | `GET /api/site-entry` downloads **all 21,775 Detailed rows** (unused!) + **all 674 Transit rows** (unused!) + **all 2,117 General rows**; General Equipment Picker filters/paginates in memory. | Unnecessary 20MB+ payload on mount. |
| **Storage Labels** | Main table is **already server-paginated** on `/api/detailed`, **but** `"انتخاب همه ردیف‌های فیلترشده"` calls `/api/detailed?all=true` (downloading all **21,775 full row objects** into React state), and A4 print preview renders unlimited labels with no batch safety guard. | Main-thread freeze / OOM when selecting or printing thousands of labels. |
| **Global Search** | `GET /api/search` hard-caps results at 200 per collection without real per-scope pagination/totals, recomputes `computeDetailedEntry` un-cached, does not strip base64 image fields, and the UI paginates client-side. | Truncated search results, slow detailed search, and wasted image bandwidth. |

### C. Aggregation & Counter Alignment Findings

| View / Module | Root Cause Found in Codebase | Measured Impact / Symptom |
| :--- | :--- | :--- |
| **Dashboard Analytics** | `GET /api/analytics` loops over all 26,327 records from scratch on every visit. Its In-Transit Pipeline widget counts **arrived rows** (`667`), without clarifying rows vs. unique packings. | Repeated full-dataset aggregation work and apparent mismatch (`667`) against Transit View (`597`). |
| **Transit Summary Bar** | `computeSelectionFormulaSummary` deduplicates arrived transit items by `packingListNo || id` (`597` unique groups out of `667` arrived rows), silently treating rows with empty packing list numbers as separate pseudo-packings. | Confusing `667` vs. `597` arrived discrepancy between Dashboard and Transit View. |
| **API Transport Layer** | When callers pass an `AbortSignal`, the shared request helper skips its own timeout guard; and when a slow GET hits timeout while online, it falls back into the local offline engine (which can freeze or misreport offline mode). | Contributes to stuck/misleading loading states when large endpoints stall. |

---

## 2. User Experience & Behavioral Improvements

1. **Zero Infinite `"در حال بارگذاری..."` States**:
   - Every operational table, picker, and form list renders clean **loading -> populated / empty / retryable error** transitions.
   - Switching tabs, changing filters, or moving between Step 1 (Section A) and Step 2 (Section B) in Substitution cleanly aborts stale requests via `AbortController` and resets state cleanly (even when 0 items are selected in Section A).
   - If a request fails or times out while online, users see an inline Persian/English error card with a one-click **"تلاش مجدد" (Retry)** button instead of an endless spinner.
2. **Instant Operational Form Opening (25–50 Rows Per Page)**:
   - Opening MTO, Substitution, Balance, GCV, MIV, SMR, OPI, OPI Minutes, Site Entry, Stocktake, Storage Labels, or Global Search fetches only lightweight metadata/history + the active page (25 or 50 rows) with base64 images stripped from all list responses.
3. **True Uncapped Stocktake Workflow**:
   - Displays the real dataset total and server-computed counted progress (e.g., `"X از ۲۱٬۷۷۵ قلم دارای وضعیت"`), server-side status filtering, and server-side pagination across all 21,775+ items.
   - Bulk status updates support both explicit selected IDs and lightweight `"Select All Matching Filter"` descriptors executed atomically on the server.
4. **Safe Bulk Selection & A4 Label Print Guard**:
   - `"انتخاب همه ردیف‌های فیلترشده"` fetches only lightweight IDs (`allIds=true`) or stores the active filter descriptor instead of downloading 21,775 full objects into browser memory.
   - In **Storage Labels**, attempting to preview or print more than **500 labels** in a single A4 batch displays a clear Persian/English safety guard advising the user to filter or print in batches of up to 500 labels (preventing browser tab freezes), while allowing safe paginated/chunked batch printing (e.g., batch 1–500, 501–1000).
5. **Transparent, Reconciled Transit & Dashboard Counters**:
   - Both **Dashboard** and **Transit View** display consistent, clearly labeled arrived metrics:
     - **ردیف‌های رسیده** (Arrived Rows — e.g., `667`)
     - **پکینگ‌های یکتای رسیده** (Unique Arrived Packings — excluding empty packing numbers, plus an explicit transparent note if rows have an empty packing list number)
   - Same clear row-vs-packing breakdown applies to **در دست ارسال** and **در دست بازرسی**.

---

## 3. Key Product & Architectural Decisions

- **Decision 1: Lightweight Document Endpoints + On-Demand Row Hydration**
  - *Chosen Approach*: Operational list endpoints (`/api/gcv`, `/api/miv`, `/api/substitutions`, `/api/estimations`, `/api/opi`, `/api/opi-minutes`, `/api/site-entry`) stop embedding the full 21,775-row `detailedItems` and 2,117-row `generalEntries` arrays. Instead, they return only the form's own documents/records, compact lookup metadata (such as lightweight packing/header references or only the specific `detailedIds`/`generalIds` referenced by the current document or selected open invitation), and pre-aggregated server calculations (such as MTO actual received/issued/remaining sums computed once on the server in `O(N)` using indexed maps!).
  - *Why*: Cuts mount payload sizes from **20–40 MB** down to **< 100 KB**, eliminating the 5.5s–10.8s main-thread freezes in `balance`, `gcv`, `smr`, `miv`, `substitutions`, and `estimations`.
  - *Alternative Considered*: Client-side caching of all 21,775 rows in global context — rejected because it still freezes fresh Incognito sessions and consumes excessive RAM.

- **Decision 2: Shared Server-Paginated Pickers (Detailed & General)**
  - *Chosen Approach*: Reuse and harden the existing shared **Detailed Item Picker** (adding `AbortController`, retryable error UI, and strict `key` separation for Step 1 vs. Step 2) and upgrade the shared **General Equipment Picker** (used by OPI and Site Entry) to query server-paginated `GET /api/general` (with eligibility filters like `noOpiOnly`, `allowOpiNo`, `noSiteEntryOnly`) instead of filtering 2,117+ rows in client memory.
  - *Why*: One shared pattern fixes OPI, Site Entry, GCV, MIV, SMR, Substitution, and Balance consistently with minimal, surgical code changes.

- **Decision 3: Server-Side Cached Analytics & Stocktake Aggregations**
  - *Chosen Approach*: Memoize Dashboard analytics and Stocktake summary counters in the server store keyed by `(projectId, dataVersion, calendar, year)`, invalidating immediately on any mutation or project switch.
  - *Why*: Eliminates redundant 26,327-record loops on repeated dashboard visits while guaranteeing 100% real-time accuracy after edits.

- **Decision 4: Bulk Print Safety Threshold (`500` Labels Per Batch)**
  - *Chosen Approach*: Cap single-pass A4 DOM rendering in Storage Labels at **500 labels per batch** with a clear Persian/English warning banner and batch-range selector (e.g., `1–500`, `501–1000`, …) when more than 500 items are selected.
  - *Why*: Keeps DOM node count bounded so Chromium print preview never freezes, while still letting users print large runs cleanly in sequential batches without losing their selection.

---

## 4. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        Browser UI (Operational Views)                       │
│                                                                             │
│  ┌─────────────────────────┐  ┌──────────────────────────┐  ┌────────────┐  │
│  │ Shared Detailed Picker  │  │ Shared General Picker    │  │ Stocktake  │  │
│  │ (GCV/MIV/SMR/Sub/BMR)   │  │ (OPI / Site Entry)       │  │ & Labels   │  │
│  │ • 25/50 server pages    │  │ • 25/50 server pages     │  │ • allIds   │  │
│  │ • AbortController+Retry │  │ • Eligibility filters    │  │ • <=500 A4 │  │
│  └───────────┬─────────────┘  └────────────┬─────────────┘  └─────┬──────┘  │
│              └─────────────────────────────┼──────────────────────┘         │
│                                            ▼                                │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ Hardened API Client (Composed Caller AbortSignal + Request Timeout)   │  │
│  │ • Never swallows real errors into silent infinite loading             │  │
│  │ • Clean offline fallback to Browser Engine ONLY when truly offline    │  │
│  └───────────────────────────────────┬───────────────────────────────────┘  │
└──────────────────────────────────────┼──────────────────────────────────────┘
                                       ▼  (gzipped JSON, zero base64 in lists)
┌─────────────────────────────────────────────────────────────────────────────┐
│                        Express Server & Store Cache                         │
│                                                                             │
│  • Paginated List APIs (/api/detailed, /api/general, /api/transit,          │
│    /api/search) — strip base64 images, support server filters/sort/allIds   │
│  • Lightweight Operational APIs (/api/estimations, /api/substitutions,      │
│    /api/balance, /api/gcv, /api/miv, /api/opi, /api/opi-minutes,            │
│    /api/site-entry) — return docs + on-demand hydration, NEVER 21k rows     │
│  • Server O(N) MTO Aggregation & Stocktake Summary + Bulk Filter Assign     │
│  • Version-Cached Analytics (/api/analytics) with Reconciled Transit Counts │
│    (Arrived Rows vs. Unique Arrived Packings + Missing Packing Notice)      │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Detailed Implementation Breakdown Across the 6 Stage 3B Items

1. **Fix Stuck `"در حال بارگذاری..."` States & Request Lifecycle**:
   - Upgrade the shared API client so caller-supplied `AbortSignal` is composed with a timeout controller (never disabling timeout) and online GET timeouts surface a clear retryable `ApiError` instead of silently hanging or corrupting online state.
   - Add `AbortController` cleanup, `try / catch / finally`, and explicit inline retryable error states to **Material Estimation**, **Substitution** (including distinct `key` props on Step 1 vs. Step 2 pickers and proper empty-Section-A handling), the shared **Detailed Item Picker**, the shared **General Equipment Picker**, and all operational history tables (**GCV**, **MIV**, **SMR**, **Balance**, **OPI**, **OPI Minutes**, **Site Entry**, **Stocktake**, **Storage Labels**, **Global Search**).

2. **Server-Side Pagination, Filtering, Sorting & Stripping Heavy Payloads**:
   - Strip all heavy base64 `itemImage` / `itemImages` from every operational and search list response (keeping on-demand single-row image routes intact).
   - Remove the unpaginated 21,775-row `detailedItems` and 2,117-row `generalEntries` payloads from `/api/gcv`, `/api/miv`, `/api/substitutions`, `/api/estimations`, `/api/opi`, `/api/opi-minutes`, and `/api/site-entry`:
     - **MTO (`/api/estimations`)**: Paginate/filter MTO records server-side and compute actual received/issued/remaining metrics server-side in a single indexed `O(N)` pass over cached `detailed` items; provide a fast server-paginated template lookup for the MTO creation modal.
     - **Balance**: Stop calling `/api/estimations` and `/api/general?pageSize=10000` on mount; fetch only lightweight BMR documents, lightweight MTO summary references, and on-demand general header metadata for selected packing numbers.
     - **GCV / MIV / SMR / Substitution**: Return only compact documents + on-demand hydration endpoint (or only the referenced `detailedIds` / `generalPackings` for a document being edited/printed), while item selection runs exclusively through the server-paginated **Detailed Item Picker**.
     - **OPI / Site Entry**: Upgrade **General Equipment Picker** to fetch server-paginated `GET /api/general` with eligibility query params (`noOpiOnly`, `allowOpiNo`, `noSiteEntryOnly`, `allIds=true`).
     - **OPI Minutes**: Return invitations, minutes, and OSDR reports lightly on mount; fetch the matching General & Detailed rows for a specific invitation on demand when the user selects that invitation.
     - **Global Search (`/api/search`)**: Upgrade to true per-scope server-side pagination (`scope`, `page`, `pageSize` 25/50) returning accurate `totals` (`{ general, detailed, transit }`), using the cached computed detailed list and stripping base64 images.
   - Mirror all new query params and lightweight responses cleanly in the browser offline engine so offline mode remains 100% functional.

3. **Remove the 1,000-Row Cap in Stocktake**:
   - Extend `GET /api/detailed` with `stocktakeStatus` filter (`all`, `counted`, `uncounted`, or exact status value) and return `stocktakeSummary` (`{ totalItems, countedTotal, uncountedTotal, matchingCountedTotal, knownStatuses }`) computed server-side across the full dataset.
   - Upgrade Stocktake View to true server-side pagination (25/50 rows per page), accurate `"X از Y قلم دارای وضعیت"` progress across all 21,775+ items, lightweight `allIds=true` / filter-descriptor selection, and server-side bulk assignment in `/api/stocktake/assign` supporting either `detailedIds` or `applyToFilter`.

4. **Lightweight "Select All Filtered Rows" & Safe Bulk Print Guard**:
   - In **Storage Labels**, replace `GET /api/detailed?all=true` with `allIds=true` (lightweight ID selection + server-returned total) and fetch label details on demand only for the active print batch (max **500 labels** per render batch).
   - Add a clear Persian/English safety guard banner & batch-range selector whenever selected labels exceed **500**, preventing browser freezes during A4 print preview.
   - Ensure **General Equipment Picker** (OPI / Site Entry) and **Stocktake** also use lightweight ID/filter-descriptor selection rather than holding thousands of full records in React state.

5. **Align & Clarify Dashboard vs. Transit / Inventory Counters**:
   - Cache `/api/analytics` computations per `(projectId, dataVersion, calendar, year)` in the server store (invalidated automatically on mutations/project switches).
   - Return reconciled transit metrics in both `/api/analytics` and `/api/transit` (`filteredSummary`):
     - Per-status **row count** (`rowCount`)
     - Per-status **unique non-empty packing list count** (`uniquePackingsCount`)
     - Count of rows with **missing packing list number** (`missingPackingNoCount`)
   - Display transparent, aligned Persian/English labels in both **Dashboard** (In-Transit Pipeline card) and **Transit View** (Summary Bar) so `667` arrived rows vs. unique arrived packings are completely consistent and self-explanatory.

6. **Version Bump (`2.27.1`), Automated Tests & End-to-End Verification**:
   - Bump app version from `2.27.0` to `2.27.1` across app version metadata and manifest with bilingual Persian + English Stage 3B release notes.
   - Add and update unit tests covering:
     - Reconciled Transit arrived rows vs. unique packings & empty-packing counting
     - Server-side Stocktake filtering, uncapped pagination, and `stocktakeSummary`
     - Lightweight operational payloads (verifying base64 image stripping and no 21k-row dump)
     - Global Search per-scope server pagination & totals
     - Storage Label 500-label print batch guard helper
     - Version `2.27.1` metadata test
   - Run full test suite, server build, TypeScript lint, client build, and headless Chromium visual/runtime verification on the live server with zero console/network errors.
