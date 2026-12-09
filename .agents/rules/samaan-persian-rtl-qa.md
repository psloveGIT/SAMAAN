---
trigger: always_on
---

# SAMAAN v6.2 — Strict Persian RTL, Typography & BiDi Law

1. **Zero `font-mono` on Persian Text or Persian Digits:**
   - NEVER apply `font-mono` / `JetBrains Mono` to Persian text, Persian digits (`۰-۹`), dates, times, weights, KPIs, or percentages.
   - Use bundled `Vazirmatn` with `font-variant-numeric: tabular-nums` for all Persian text and numeric displays.
   - Restrict `JetBrains Mono` (`dir="ltr" whitespace-nowrap shrink-0`) via `<CodePill>` strictly to pure Latin technical codes (`MIV-0342-NK`, `OPI-088`, `W1-B4`, `10MBA10AA001`, URLs, `Ctrl+K`).
2. **BiDi Isolation & Fractions:**
   - Never render ambiguous RTL fractions like `۵ / ۳` or `۱۲ / ۹`. Always write explicit text: `۳ از ۵` / `۹ از ۱۲` in Persian (`3 of 5` in English).
   - Isolate percentages (`⁦100%⁩` / `۱۰۰٪` properly ordered, never flipped `٪۱۰۰`) and ranges (`⁦11 – 17⁩`, never `17 – 11`).
   - Apply `dir="ltr" text-left` explicitly to English technical descriptions, URL inputs, and email/username inputs.
3. **24-Hour Time & Jalali Dates:**
   - NEVER use native browser `<input type="time">` in Persian mode (renders English AM/PM). Always use shared `<TimeSelector24h>`.
   - Default timezone: `Asia/Tehran`. Default display: Jalali (`۱۴۰۵/۰۹/۱۷`). Gregorian equivalent appears ONLY in a non-shifting hover/click tooltip or when user enables dual-date setting.
4. **100% Pure Bilingual Mode:**
   - Every visible string MUST live in i18n dictionaries (`fa` default + `en`).
   - When switched to English (`dir="ltr"`), ZERO leftover Persian text, subtitles, or Persian digits may appear anywhere.
5. **Input Normalization:**
   - Always convert Persian/Arabic digits (`۰-۹`, `٠-٩`) to Latin (`0-9`) cleanly starting from index 0, normalize `ي→ی` and `ك→ک`, trim whitespace, and support ZWNJ-insensitive search.
