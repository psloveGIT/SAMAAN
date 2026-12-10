# 06 — Design System, 4 Liquid Glass Themes & UX Craft (v6.2)

## Design Philosophy: "Refined Equal-Halo Liquid Glass"

SAMAAN combines the tactile elegance of modern translucent glass with the calm, crisp
legibility of a 10-hour industrial operations console. Every surface is fast, structured,
and completely free of visual clutter.

---

## 1. The 4 Official Liquid Glass Themes (Unified Halo & Glass Engine)

All 4 themes are built on **ONE unified CSS variable physics engine** so the glass frostiness,
ambient background cloud intensity, and top-edge card/menu specular halo strength feel
**100% identical in intensity and balance** across all 4 palettes — only the color hue changes.

| Theme Key      | Persian Name                              | Base Canvas & Glass Surface                                                                                                                         | Accent & Specular Halo Color                                                                        | Notes                                                                                       |
| -------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `white-blue`   | **سفید شیشه‌ای (آبی)** _(Default Light)_   | Bright pearl ice-white (`#F4F8FC`) + genuinely translucent milky-white frosted panels (`rgba(255,255,255,0.68)`)                                    | **Clear, vivid soft sky-blue** (`#0EA5E9` / `#38BDF8`) ambient glow + crisp blue top-edge halo      | Sky-blue tint MUST be clearly noticeable and authentically glassy (not faint or flat white) |
| `navy-gold`    | **سرمه‌ای شیشه‌ای (طلایی)** _(Default Dark)_ | Deep midnight navy (`#081020`) + frosted navy glass panels (`rgba(15,28,50,0.66)`)                                                                  | **Warm champagne-gold** (`#F59E0B` / `#FBBF24`) ambient glow + crisp golden top-edge halo           | Executive power-plant flagship look                                                         |
| `black-silver` | **مشکی شیشه‌ای (نقره‌ای)**                  | Pure obsidian jet-black (`#060709`) + smoked-black glass panels (`rgba(18,20,25,0.68)`)                                                             | **Cool moonlight silver-white** (`#E2E8F0` / `#94A3B8`) ambient glow + crisp platinum top-edge halo | Architectural, monochrome minimalism                                                        |
| `green-orange` | **سبز تیره شیشه‌ای (نارنجی)**              | Calm deep pine-slate dark green (`#071411` — muted dark green-charcoal, NEVER loud neon green) + frosted forest-slate glass (`rgba(14,32,27,0.66)`) | **Warm burnt-orange** (`#F97316` / `#FB923C`) ambient glow + crisp orange top-edge halo             | High warmth & calm contrast for long shifts                                                 |

### Equal-Halo CSS Architecture

- `--glass-blur`: `14px` (scaled cleanly by user's `0%–100%` transparency slider; `0px` when Glass Mode is OFF).
- `--halo-bg-alpha`: unified ambient mesh cloud intensity across all 4 themes (calibrated for perceptual parity between light & dark).
- `--halo-top-border`: crisp `1px` specular top gradient + soft `16px` top inner/outer glow on KPI cards, active sidebar item, top command bar, and main ledger container.
- **Data Table Surface Law:** Inside the frosted ledger frame, table rows maintain high contrast and crisp subtle dividers so 50,000 rows of technical codes and numbers remain effortless to scan.

---

## 2. Universal Comfort & Field Modes (Available on ALL 4 Themes)

1. **Glass Intensity Slider (0%–100%) + 1-Click Disable Glass («حالت ساده بدون شیشه»):** Instantly turns off blur/translucency for maximum speed on low-end 4 GB RAM site PCs.
2. **Outdoor Sunlight High-Contrast Mode («حالت زیر آفتاب»):** Automatically overrides any active theme with pure `#FFFFFF` background, `#000000` bold text, `2px` dark borders, vivid high-contrast status pills, and zero transparency for direct outdoor sun readability.
3. **Eye-Care Blue-Light Warm Filter («محافظ چشم / فیلتر نور آبی»):** 1-click top-bar toggle + `0%–70%` warm amber overlay slider + optional automatic night schedule (`18:00–07:00`) calibrated not to muddy green/amber/red status badges.
4. **3 Layout Densities:** Compact Excel (`فشرده اکسل`), Standard (`استاندارد`), Touch/Mobile (`لمسی موبایل`, touch targets ≥ 44px) + live Font Scaler (`A-` / `A+`).
5. **Privacy Blur Curtain (`Alt+H`):** 1-click blur of sensitive values/names when visitors stand behind the monitor.

---

## 3. Adaptive Dual-Mode Glass Power Cube Logo

- Based on the **clean pearl-white isometric frosted glass Power Cube with internal S-energy geometry**.
- **Adaptive Behavior:**
  - In-app header, login screen, and browser SVG favicon dynamically adapt palette & inner specular glow to Light/Dark OS mode and active theme (pearl-blue on Light, navy-gold / obsidian-silver / forest-orange on Dark).
  - PWA `manifest.json` provides crisp transparent/maskable icons designed to look sharp on both Light and iOS 18+ / Android Dark Home Screen modes.

---

## 4. Typography, RTL & BiDi Standards

- **Self-Hosted Fonts Only:**
  - `Vazirmatn` (Persian UI + ALL Persian digits/KPIs/dates with `font-variant-numeric: tabular-nums`).
  - `Inter` (English UI).
  - `JetBrains Mono` (STRICTLY Latin technical codes inside `<CodePill dir="ltr">`).
- **Hard Bans:**
  - NEVER `font-mono` on Persian text or Persian digits.
  - NEVER native `<input type="time">` in Persian mode → use `<TimeSelector24h>`.
  - NEVER ambiguous RTL fractions (`۵ / ۳`) → always `۳ از ۵`.
  - NEVER flipped percentages (`٪۱۰۰`) or reversed ranges (`17 – 11`).
  - NEVER leftover Persian text/subtitles when switched to English (`LTR`).

---

## 5. Layout Skeleton & Shared UI Primitives (`apps/web/src/components/ui/`)

- **Desktop Layout:** Collapsible RTL right sidebar (grouped cleanly into: عمومی / ورود کالا / خروج و مصرف / اسناد و کنترل / تنظیمات) + floating glass Top Command Bar (Plant Switcher `NK`, Global `Ctrl+K` Search, Online/Sync status pill, Theme/Glass/Eye-Care/Privacy quick controls, User Profile) + 4 compact KPI cards + Excel-like virtualized Data Table + Slide-Over Detail Drawers.
- **Mobile Layout (`< lg`):** One-handed bottom thumb bar (Dashboard, Search, QR Scan, Quick Add, Menu); slide-over menu ALWAYS ignores desktop collapsed state.
- **Mandatory Shared Primitives:**
  `GlassCard`, `AppModal` (3-part fixed header / scrollable body / fixed footer), `SlideDrawer`, `SectionHeader`, `AppButton`, `FormField`, `StatusBadge`, `CodePill`, `DataTable` (honoring gridlines, zebra striping, frozen key column, Excel-safe copy), `TimeSelector24h`, `GlassSkeleton`.

---

## 6. Core User Preferences (v1 Built-in)

Persisted per user & exportable as JSON:

- Active theme (`white-blue`, `navy-gold`, `black-silver`, `green-orange`, or Auto OS Light/Dark)
- Glass toggle + intensity (0–100%), Sunlight mode, Eye-Care filter + intensity + schedule
- Digit style (Persian / Latin), thousands separator (`٬` / `,`), currency display (`ریال` / `تومان` / dual)
- Date format (`۱۴۰۵/۰۹/۱۷` / `۱۷ آذر ۱۴۰۵`), dual Jalali+Gregorian toggle
- Table gridlines, zebra striping, Excel-Safe Copy, Smart Paste Auto-Clean
- Auto-lock idle timeout (5 / 15 / 30 / 60 min), Privacy Blur (`Alt+H`)
- Default label size (A4 2×4 or Thermal `50×30`, `70×50`, `100×70`), Auto File Naming pattern, Photo compression quality (`100KB / 150KB / 400KB`) & optional Photo Stamp.
