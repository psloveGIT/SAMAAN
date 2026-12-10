# 09 — Open Questions & Resolved Decisions (v6.2)

## Resolved by Owner (Locked in v6.2)

- ✅ **GCV Flow:** Confirmed `org → GCV → contractor → MIV → site_installed` (MIV can also issue directly from `org`).
- ✅ **MIV Issuance:** Supports BOTH immediate 1-shot issuance and multi-stage partial issuance (`miv_requests` + `miv_issues`).
- ✅ **Neka 2-Page Guard Form:** Independent optional pre-arrival document (`guard_pre_entries`) that auto-populates the Arrival Notice; toggleable per project.
- ✅ **Temporary Entry (ورود موقت):** Lightweight standalone register (`temporary_entries`) — sufficient as a tracked list without touching `stock_moves`.
- ✅ **Form `FQP02/03-03` Official Title:** Confirmed **«مواد و تجهیزات ناشناخته»** (Unidentified Material/Equipment).
- ✅ **Label Printing:** Both A4 sticker sheets AND **Thermal Roll Label Printers** (`50×30`, `70×50`, `100×70 mm`), strictly separated from official QA Storage Labels (no QR).
- ✅ **Security Policies Restored:** Single concurrent session default (with owner multi-session override), `@mapnagroup.com` verified badge, and offline PIN / Biometric unlock.
- ✅ **Notification Hub:** Core In-App + Web Push built-in; Bale, Eitaa, Rubika, SMS, Email as OFF-by-default server plugins.
- ✅ **Server & OS:** ArvanCloud 2 vCPU / **4 GB RAM** / **30 GB SSD** / **Ubuntu 24.04 LTS** + Arvan Object Storage backups; local dev first via zero-install **PGlite**.
- ✅ **Visual System:** 4 equal-halo Liquid Glass themes (`white-blue` with vivid soft blue, `navy-gold`, `black-silver`, `green-orange`) + Sunlight + Eye-Care + Adaptive Glass Power Cube SVG icon.

## Still Open (Data-Dependent — Safe Configurable Defaults Active)

| #   | Question                                                                                     | Safe Default Until Confirmed                                                            |
| --- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | Original `.docx`/`.xlsx` file for Purchase Request `MD1EX-FQW15/01-05`                       | Spec locked in `docs/11`; template built once file is added to `samples/forms/general/` |
| 2   | Exact NK document numbering patterns (`MIV`, `GCV`, `MR`, `Liq`, etc.)                       | Extracted from real NK sheets during Phase 2 (`docs/legacy-mapping.md`)                 |
| 3   | Exact NK warehouse & location hierarchy (`W1`, `W2`, `W3`, `S/SS`, `CR`, `CF-20-B4`, `CH-0`) | Import all codes found in Phase 2 sheets; owner arranges tree in UI                     |
| 4   | Exact `rows_per_page` of each official Word/Excel form                                       | Measured automatically from original files in Phase 5                                   |
| 5   | Exact pattern of «کد استراتژی» (`NK-FOS-1-R00`) on Purchase Request                          | Free text with last-used autocomplete per project                                       |
| 6   | SMS / Bale / Eitaa gateway credentials for production                                        | Disabled (`OFF`) by default; configured in server `.env` whenever ready                 |
