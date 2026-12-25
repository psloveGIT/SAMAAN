---

## trigger: always_on

# SAMAAN v6.2 — Permanent Unified Design System Law

Every UI view, modal, drawer, card, and table across Phases 0–8 MUST obey these rules strictly:

1. **Shared Primitives Only (`apps/web/src/components/ui/`):**
   - Never hand-roll ad-hoc modal, card, badge, code chip, or table styles in feature pages.
   - Always import `GlassCard`, `AppModal`, `SlideDrawer`, `SectionHeader`, `AppButton`, `FormField`, `StatusBadge`, `CodePill`, `DataTable`, and `TimeSelector24h`.
2. **4 Official Equal-Halo Liquid Glass Themes (Unified Token Engine):**
   - Every theme shares the EXACT same glass physics tokens (`--glass-blur`, `--glass-alpha`, `--halo-bg-opacity`, `--halo-top-opacity`, `--border-specular-alpha`). Only palette hues change:
     1. `white-blue` (Default Light): Pearl White glass + **clear, vivid soft sky-blue halo** (`#38BDF8` / `#0EA5E9` — distinctly noticeable and genuinely glassy, never washed out).
     2. `navy-gold` (Default Dark): Deep Midnight Navy glass + **warm champagne-gold halo** (`#F59E0B` / `#FBBF24`).
     3. `black-silver` (Dark): Pure Obsidian Black smoked glass + **cool moonlight silver-white halo** (`#E2E8F0` / `#94A3B8`).
     4. `green-orange` (Dark): Deep Pine-Slate Green glass (calm executive dark green-charcoal, never neon green) + **warm burnt-orange halo** (`#F97316` / `#FB923C`).
3. **Universal Overlays & Accessibility Modes (Active Across ALL 4 Themes):**
   - **Glass Intensity Slider (0%–100%) + 1-Click Disable Glass** ("حالت ساده بدون شیشه") for low-end site PCs (4 GB RAM).
   - **Outdoor Sunlight High-Contrast Mode:** Pure high-contrast solid surfaces, 2px dark borders, WCAG AAA contrast, automatically disables glass transparency and halos.
   - **Eye-Care Blue-Light Warm Filter:** 1-click toggle + 0%–70% intensity slider + optional night schedule that protects eyes without muddying red/amber/green status badges.
   - **Adaptive Dual-Mode Glass Power Cube SVG Logo:** Based on the pearl-white isometric Power Cube with S-energy motif, dynamically adapting surfaces & specular glow to Light/Dark OS and active theme.
4. **Performance & Layout Discipline:**
   - Never use `transition-all`. Use targeted `transition-colors` / `transition-transform duration-200 ease-out`.
   - Apply `backdrop-filter` ONLY on top-level containers (top bar, sidebar, KPI cards, table container, modals) — never nest multiple blurred elements.
   - `AppModal` MUST use a 3-part flex container (`max-h-[90vh] flex flex-col overflow-hidden`): fixed header + `flex-1 overflow-y-auto` scrollable body + fixed footer.
   - Mobile drawer (`< lg`) MUST ignore desktop collapsed sidebar state and always render full expanded labels.
5. **Unified Button Hierarchy Law (`AppButton`):**
   - Sibling actions across Auth, Dashboard, TopBar, Modals, Drawers, and Admin Console tabs MUST follow one consistent visual hierarchy (never mix `primary` and `secondary` on sibling creation buttons):
     - **`primary`:** Form submission & entity creation (`+ جدید` / `+ افزودن` with consistent `Plus` icon, `ذخیره`, `ورود`, `تأیید`).
     - **`secondary`:** Navigation & utility actions (`انصراف`, `کپی ایمن برای اکسل`, `بازگشت`, `به‌روزرسانی`, `مدیریت`, preview/demo triggers).
     - **`danger`:** Destructive or revoking actions (`خروج`, `ابطال`, `حذف`, `رد`).

## Strict Anti-Drift Component Law (Phases 2–8)

To guarantee permanent 100% visual cohesion across Phases 0–8, **raw ad-hoc `<button>` elements, custom tab bars, custom filter pill styles, custom KPI stat boxes, or custom page headers are strictly forbidden inside `apps/web/src/features/**`**.

Every feature page MUST compose strictly from the locked primitives exported by `apps/web/src/components/ui/`:

- **Page Headers:** Always use `PageHeader` (uniform title, subtitle, and identical `secondary` `size="sm"` RTL/LTR Back-to-Dashboard button).
- **Navigation Tabs & Steppers:** Always use `AppTabs` (`variant="primary"` for top-level page tabs, `variant="sub"` for compact secondary segmented/stepper controls) — uniform `rounded-xl` geometry with horizontal scroll fade edges.
- **Filter Bars & Sheet Switchers:** Always use `AppFilterPills` — uniform `rounded-xl` buttons with unified subtle theme-accent active state (`nav-item-active`). NEVER mix `rounded-full` bright solid pills with `rounded-xl` buttons, and NEVER stack multiple solid `primary` buttons/pills on top of each other.
- **Stat / KPI Cards & Ledger Buckets:** Always use `KpiCard` (`size="md"` for Dashboard, `size="compact"` for operational summaries & ledger balances) so every stat card shares the identical border, hairline specular top, and tabular typography.
- **Buttons:** Always use `AppButton` (uniform `rounded-xl` radius across all sizes; `whitespace-nowrap` on `xs` and `sm`). NEVER override buttons to `rounded-full`.
- **Tables:** Always use `DataTable` (content-sized height up to max scroll cap with zero blank void below short tables, plain muted non-interactive row-count metadata, explicit `عملیات` / `Action` column headers whenever rows have actions, and disabled Excel-safe copy on empty tables). NEVER wrap a `DataTable` inside an extra `GlassCard`.
- **No Ad-Hoc Tabs, Blank Action Headers, Raw Checkboxes, or `.000` Defaults (Phases 5–8):**
  - NEVER build ad-hoc underlined text tabs; always use `AppTabs` (`variant="primary"` / `variant="sub"`).
  - NEVER leave the `عملیات` / `Action` column header blank or omit row actions on view/edit/resolve records.
  - NEVER render raw browser-default `<input type="checkbox">`; always apply `className="samaan-checkbox"` for uniform dark/light theme contrast.
  - NEVER pre-fill numeric quantity inputs with trailing `.000` decimals (`0.000` → `0`, `12.000` → `12`), and NEVER default optional expiry dates (`expiryDate`) to today's date.
- **Overlays & Layering:** Always use portaled `AppModal` (`z-[9100]`) and `AppDrawer` (`z-[9000]`) with full-viewport `absolute inset-0` scrims strictly above `TopBar` (`z-30`) and `MobileBottomBar` (`z-40`), and strictly below `QuickLockOverlay` (`z-[9200]`) and `.eyecare-overlay` (`z-[99999]`).
