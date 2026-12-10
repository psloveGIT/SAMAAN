# 05 — Legacy Excel Import, Migration & Export (v6.2)

## 3-Stage Bulletproof Import Pipeline

`upload → streaming parse (exceljs) → staging tables (raw cell + sheet/row/col) → cleaning & alias rules → validation report (errors/warnings per cell) → interactive review UI (inline fix, alias map, multi-value pairing) → commit`.
Nothing touches production tables until the owner clicks «ثبت نهایی واردسازی».

- **Idempotent Upsert:** Each legacy row gets a deterministic signature (sheet + key columns hash); re-importing an updated workbook updates cleanly without duplication.
- **Historical Replay:** Commit replays history as posted documents flagged `legacy = true` preserving original legacy numbers so the ledger reproduces exact real balances.
- **Reconciliation Report:** Compares computed ledger balances vs the workbook's own balance columns, listing every discrepancy with exact sheet/row numbers.
- **Multi-Plant Mapping Profiles:** Neka (`001-Detail packing MD1`) is built first; mapping profiles are saved per project so any future plant's custom Excel columns map cleanly (unmapped extra columns preserved in `custom_fields jsonb`).
- **Bulk Legacy PDF Auto-Matcher:** Allows selecting a local folder of historical scanned PDFs (e.g. `MAP-NK-003.pdf`, `PS-NK-024.pdf`) to auto-match and attach them to imported records by document number.
- **Phase 2 Stop Point:** Read `samples/*.xlsx`, produce `docs/legacy-mapping.md` (every sheet & column → target field + cleaning rule), and STOP for owner approval before committing.

## Verified Neka Cleaning Rules (Mandatory Unit Tests)

| Issue Found in Real Sheets           | Real Example                                                        | Rule                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 2-digit Jalali year                  | `03.10.15`, `99.08.06`, `00.01.17`                                  | `yy < 50 → 14yy`, else `13yy` (configurable pivot)                                                            |
| Trailing separators / Persian digits | `04.03.22.`                                                         | Accept `. / -`, normalize Persian digits, strip trailing dots                                                 |
| Impossible date                      | `03.21.21` (month 21)                                               | Hard error → manual fix in staging; never guess                                                               |
| Cross-sheet date mismatch            | `01.04.28` vs `04.01.28`                                            | Warning showing both; owner selects                                                                           |
| Multi-values in one cell             | `3270/2325 و 3270/2288`; 809 multi-line MIV cells (3 MIVs, 2 dates) | Field-specific tokenizer (release `\d+/\d+` is ONE token); split newlines; unequal counts → manual pairing UI |
| Typos & spacing                      | `Auxilary`, `Latteral`, `Expantion`, `Busduct`, `Md1`, `Fin Fan `   | Case/space-insensitive alias tables pre-seeded                                                                |
| Same party, multiple names           | `Petro Gas Parsa`=`PGP`, `Shahir Sanat`=`SSK`, `Ideh Royan`=`IRFA`  | `party_aliases`                                                                                               |
| Gross < Net weight                   | `12` vs `77.4`; `4550` vs `5490`                                    | Warning (overridable with reason)                                                                             |
| Shipment total copied to every row   | Monavar Gostar `10,810` repeated                                    | Detect identical weight across all rows of one shipment → store at shipment level, do not double-sum          |
| Mixed dimension units                | cm and mm mixed                                                     | Heuristic + warning; store strictly in **mm**                                                                 |
| Weight placed in height column       | Rows 39, 433                                                        | Value matches weight column → warning                                                                         |
| Swapped columns                      | Bill of lading ↔ Iranian plate (rows 40–43)                         | Detect Iranian plate pattern, offer 1-click swap                                                              |
| Scale weight outlier                 | `220000` (likely `22000`)                                           | Outlier warning vs gross weight ratio                                                                         |
| Non-release text in release column   | «تأیید صورت جلسه ورود», `R.N-0022`, `KHM-003`                       | Move to remarks + warning                                                                                     |
| Duplicate prefix across suppliers    | `PS-NK-001` (Pars & Palasazeh)                                      | Uniqueness scoped by supplier when configured                                                                 |
| Delivered > Received                 | Recv 16 / Deliv 17; Actual 2 / GCV 4                                | Hard error; importable ONLY as explicit «مورد اختلاف» with owner approval                                      |
| Free-text shipment refs (Liquidity)  | `1977`, `2154`                                                      | Fuzzy match with confidence score + manual confirm                                                            |
| Out-of-series liquidity number       | `LIQ-045`, `Liq-NK-080` + stray digit                               | Warning                                                                                                       |
| Question-mark placeholders           | `?`, `؟`                                                            | Convert to `null` + warning                                                                                   |
| Excel float artifacts                | `1042.4000000000001`                                                | Parse via `decimal.js` & round to field scale                                                                 |

## Export

1. **Exact Legacy 4-Sheet Export:** Generates General, In-Transit, Detail, and Liquidity sheets with the exact original sheet names, headers, column order, and formatting so reporting to MAPNA HQ continues seamlessly. (Golden round-trip test required.)
2. **Any Grid Export:** Export any filtered/sorted table view to styled `.xlsx` or UTF-8 BOM `.csv`.
3. **Excel-Safe Copy:** Copies selected rows/numbers cleanly without Persian BiDi corruption when pasted into Windows Excel.
