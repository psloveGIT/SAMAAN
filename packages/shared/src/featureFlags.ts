import { z } from 'zod';

export type ModuleTier = 'core' | 'plugin' | 'experimental';
export type ModulePhase = '0-7' | '7.5' | '8';

export type ModuleGroup =
  | 'core'
  | 'receiving'
  | 'labels'
  | 'workspace'
  | 'tools'
  | 'yard'
  | 'control'
  | 'knowledge'
  | 'notifications'
  | 'experimental';

export type ModuleKey =
  | 'core.receiving'
  | 'core.temporary_entries'
  | 'core.inventory'
  | 'core.opi'
  | 'core.gcv'
  | 'core.miv'
  | 'core.mr'
  | 'core.smr'
  | 'core.bmr'
  | 'core.purchase_request'
  | 'core.liquidity'
  | 'core.forms'
  | 'core.labels_a4'
  | 'core.notifications_inapp'
  | 'plugins.guard_pre_entry'
  | 'labels.thermal'
  | 'control.resupply_debt'
  | 'forms.qr_on_forms'
  | 'workspace.hub'
  | 'workspace.checklist'
  | 'workspace.dispatch'
  | 'workspace.shifts'
  | 'workspace.crane_board'
  | 'workspace.notice_board'
  | 'workspace.phone_briefing'
  | 'tools.engineering'
  | 'tools.site_slang'
  | 'tools.glossary'
  | 'yard.returns_triage'
  | 'yard.tarpaulin_pool'
  | 'yard.climate_logbook'
  | 'yard.preservation_cards'
  | 'yard.master_pallet'
  | 'yard.heavy_lift'
  | 'control.critical_path'
  | 'control.scorecards'
  | 'control.smart_avl'
  | 'control.paint_calculator'
  | 'control.audit_pack'
  | 'control.media_vault'
  | 'knowledge.encyclopedia'
  | 'notifications.bale'
  | 'notifications.eitaa'
  | 'notifications.rubika'
  | 'notifications.sms'
  | 'notifications.email'
  | 'experimental.ai_copilot'
  | 'experimental.weather'
  | 'experimental.map3d'
  | 'experimental.ral_matcher'
  | 'experimental.ai_counting'
  | 'experimental.nfc';

export interface ModuleDefinition {
  key: ModuleKey;
  tier: ModuleTier;
  phase: ModulePhase;
  group: ModuleGroup;
  nameFa: string;
  nameEn: string;
  canRemoveSafely: boolean;
  dependsOn?: readonly ModuleKey[];
}

export const FEATURE_MODULES: readonly ModuleDefinition[] = [
  // Core (v1 Bulletproof Core — always enabled)
  {
    key: 'core.receiving',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'در راه و صورتجلسه ورود',
    nameEn: 'In-Transit & Arrival Notice',
    canRemoveSafely: false,
  },
  {
    key: 'core.temporary_entries',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'ورود موقت (ابزار و تجهیزات)',
    nameEn: 'Temporary Entries Register',
    canRemoveSafely: false,
  },
  {
    key: 'core.inventory',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'موجودی، نگله‌ها و لات‌ها',
    nameEn: 'Inventory, Packages & Stock Lots',
    canRemoveSafely: false,
  },
  {
    key: 'core.opi',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'گشایش و بازرسی (OPI) و مغایرت‌ها',
    nameEn: 'OPI & Discrepancy Documents',
    canRemoveSafely: false,
  },
  {
    key: 'core.gcv',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'تحویل امانی به پیمانکار (GCV)',
    nameEn: 'Contractor Custody Transfer (GCV)',
    canRemoveSafely: false,
  },
  {
    key: 'core.miv',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'درخواست و حواله خروج کالا (MIV)',
    nameEn: 'Material Issue Voucher (MIV)',
    canRemoveSafely: false,
  },
  {
    key: 'core.mr',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'درخواست متریال کارگاه (MR)',
    nameEn: 'Material Requisition (MR)',
    canRemoveSafely: false,
  },
  {
    key: 'core.smr',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'ارجاع مازاد کالا (SMR)',
    nameEn: 'Surplus Material Return (SMR)',
    canRemoveSafely: false,
  },
  {
    key: 'core.bmr',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'گزارش موازنه مصرف (BMR)',
    nameEn: 'Balance of Material Report (BMR)',
    canRemoveSafely: false,
  },
  {
    key: 'core.purchase_request',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'درخواست خرید کالای پروژه (FQW15)',
    nameEn: 'Project Purchase Request (FQW15)',
    canRemoveSafely: false,
  },
  {
    key: 'core.liquidity',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'نقدینگی حمل و تخلیه (Liq)',
    nameEn: 'Transport & Handling Liquidity',
    canRemoveSafely: false,
  },
  {
    key: 'core.forms',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'موتور فرم‌های رسمی QA',
    nameEn: 'Official QA Form Engine',
    canRemoveSafely: false,
  },
  {
    key: 'core.labels_a4',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'برچسب انبارش و QR برگه A4',
    nameEn: 'Storage & A4 Sheet QR Labels',
    canRemoveSafely: false,
  },
  {
    key: 'core.notifications_inapp',
    tier: 'core',
    phase: '0-7',
    group: 'core',
    nameFa: 'مرکز اعلان‌های درون‌برنامه‌ای و وب‌پوش',
    nameEn: 'In-App & Web Push Notifications',
    canRemoveSafely: false,
  },

  // Modular Plugins (Zero-Coupling, canRemoveSafely: true)
  {
    key: 'plugins.guard_pre_entry',
    tier: 'plugin',
    phase: '0-7',
    group: 'receiving',
    nameFa: 'فرم دوبرگی پیش‌ورود حراست',
    nameEn: 'Two-Page Security Guard Pre-Entry',
    canRemoveSafely: true,
  },
  {
    key: 'labels.thermal',
    tier: 'plugin',
    phase: '0-7',
    group: 'labels',
    nameFa: 'چاپگر رول حرارتی QR',
    nameEn: 'Thermal Roll QR Label Printer',
    canRemoveSafely: true,
  },
  {
    key: 'control.resupply_debt',
    tier: 'plugin',
    phase: '0-7',
    group: 'control',
    nameFa: 'دفتر پیگیری بدهی تأمین مجدد',
    nameEn: 'Re-Supply Obligations Tracker',
    canRemoveSafely: true,
  },
  {
    key: 'forms.qr_on_forms',
    tier: 'plugin',
    phase: '0-7',
    group: 'labels',
    nameFa: 'درج QR روی فرم‌های رسمی QA',
    nameEn: 'QR Code on Official QA Forms',
    canRemoveSafely: true,
  },
  {
    key: 'workspace.hub',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'میز کار و هاب تیم انبار',
    nameEn: 'Workspace & Site Team Hub',
    canRemoveSafely: true,
  },
  {
    key: 'workspace.checklist',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'چک‌لیست روزانه و انتقال هوشمند ۱۶:۳۰',
    nameEn: 'Daily Checklist & 16:30 Rollover',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'workspace.dispatch',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'ارجاع ۳ ثانیه‌ای کار با احترام به مرخصی',
    nameEn: '3-Second Team Dispatch',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'workspace.shifts',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'شیفت‌های اقماری و تحویل شیفت',
    nameEn: 'Rotation Shifts & Handover',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'workspace.crane_board',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'تابلوی رزرو جرثقیل و رادار پیک تخلیه',
    nameEn: 'Crane Board & Peak Unloading Radar',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'workspace.notice_board',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'تابلوی اعلانات و امانت ابزار کارگاه',
    nameEn: 'Notice Board & Tool Lending',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'workspace.phone_briefing',
    tier: 'plugin',
    phase: '7.5',
    group: 'workspace',
    nameFa: 'کارت پاسخگویی تلفنی ۳۰ ثانیه‌ای',
    nameEn: '30-Second Phone Briefing Card',
    canRemoveSafely: true,
    dependsOn: ['workspace.hub'],
  },
  {
    key: 'tools.engineering',
    tier: 'plugin',
    phase: '7.5',
    group: 'tools',
    nameFa: 'ماشین‌حساب مهندسی آفلاین',
    nameEn: 'Offline Engineering Calculator',
    canRemoveSafely: true,
  },
  {
    key: 'tools.site_slang',
    tier: 'plugin',
    phase: '7.5',
    group: 'tools',
    nameFa: 'فرهنگ اصطلاحات کارگاهی (Site Slang)',
    nameEn: 'Bilingual Site Slang Dictionary',
    canRemoveSafely: true,
  },
  {
    key: 'tools.glossary',
    tier: 'plugin',
    phase: '7.5',
    group: 'tools',
    nameFa: 'واژه‌نامه اختصارات نیروگاهی',
    nameEn: 'Power-Plant Acronym Glossary',
    canRemoveSafely: true,
  },
  {
    key: 'yard.returns_triage',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'صف تعیین تکلیف برگشتی‌های ناشناس',
    nameEn: 'Unidentified Returns Triage Queue',
    canRemoveSafely: true,
  },
  {
    key: 'yard.tarpaulin_pool',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'استخر برزنت و کاور حفاظتی',
    nameEn: 'Tarpaulin & Cover Pool',
    canRemoveSafely: true,
  },
  {
    key: 'yard.climate_logbook',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'دفتر ثبت دما و رطوبت QA',
    nameEn: 'Climate & Humidity QA Logbook',
    canRemoveSafely: true,
  },
  {
    key: 'yard.preservation_cards',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'کارت‌های نگهداشت و سرویس تجهیزات',
    nameEn: 'Equipment Preservation Cards',
    canRemoveSafely: true,
  },
  {
    key: 'yard.master_pallet',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'تجمیع پالت مادر (Master Pallet)',
    nameEn: 'Master Pallet Consolidation',
    canRemoveSafely: true,
  },
  {
    key: 'yard.heavy_lift',
    tier: 'plugin',
    phase: '7.5',
    group: 'yard',
    nameFa: 'کارت ریگینگ و بارهای سنگین',
    nameEn: 'Heavy-Lift & Rigging Card',
    canRemoveSafely: true,
  },
  {
    key: 'control.critical_path',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'رادار مسیر بحرانی نصب و استراکچر',
    nameEn: 'Critical-Path Installation Radar',
    canRemoveSafely: true,
  },
  {
    key: 'control.scorecards',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'کارت امتیاز پیمانکاران و شرکت‌های حمل',
    nameEn: 'Contractor & Carrier Scorecards',
    canRemoveSafely: true,
  },
  {
    key: 'control.smart_avl',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'قوانین خرید و فهرست وندورهای مجاز (AVL)',
    nameEn: 'Smart AVL & Procurement Rules',
    canRemoveSafely: true,
  },
  {
    key: 'control.paint_calculator',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'محاسبه‌گر سفارش خالص رنگ و مصرفی',
    nameEn: 'Paint & Consumables Net Calculator',
    canRemoveSafely: true,
  },
  {
    key: 'control.audit_pack',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'پک آمادگی ممیزی داخلی و کالیبراسیون',
    nameEn: 'Audit Readiness & Calibration Pack',
    canRemoveSafely: true,
  },
  {
    key: 'control.media_vault',
    tier: 'plugin',
    phase: '7.5',
    group: 'control',
    nameFa: 'گاوصندوق مستندات O&M و تسویه نهایی PAC',
    nameEn: 'O&M Media Vault & PAC Cockpit',
    canRemoveSafely: true,
  },
  {
    key: 'knowledge.encyclopedia',
    tier: 'plugin',
    phase: '7.5',
    group: 'knowledge',
    nameFa: 'دایره‌المعارف مصور تجهیزات و ۲۱۳ رنگ RAL',
    nameEn: 'Visual Material Encyclopedia & 213 RAL',
    canRemoveSafely: true,
  },
  {
    key: 'notifications.bale',
    tier: 'plugin',
    phase: '7.5',
    group: 'notifications',
    nameFa: 'آداپتور اعلان بله (Bale)',
    nameEn: 'Bale Bot Notification Adapter',
    canRemoveSafely: true,
  },
  {
    key: 'notifications.eitaa',
    tier: 'plugin',
    phase: '7.5',
    group: 'notifications',
    nameFa: 'آداپتور اعلان ایتا (Eitaa)',
    nameEn: 'Eitaa Bot Notification Adapter',
    canRemoveSafely: true,
  },
  {
    key: 'notifications.rubika',
    tier: 'plugin',
    phase: '7.5',
    group: 'notifications',
    nameFa: 'آداپتور اعلان روبیکا (Rubika)',
    nameEn: 'Rubika Bot Notification Adapter',
    canRemoveSafely: true,
  },
  {
    key: 'notifications.sms',
    tier: 'plugin',
    phase: '7.5',
    group: 'notifications',
    nameFa: 'آداپتور پیامک ایرانی',
    nameEn: 'Iranian SMS Gateway Adapter',
    canRemoveSafely: true,
  },
  {
    key: 'notifications.email',
    tier: 'plugin',
    phase: '7.5',
    group: 'notifications',
    nameFa: 'آداپتور ایمیل SMTP',
    nameEn: 'SMTP Email Notification Adapter',
    canRemoveSafely: true,
  },

  // Phase 8 Experimental (Strictly OFF by default)
  {
    key: 'experimental.ai_copilot',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'دستیار هوشمند انبار (AI Copilot)',
    nameEn: 'Server-Proxied AI Warehouse Copilot',
    canRemoveSafely: true,
  },
  {
    key: 'experimental.weather',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'هواشناسی خودکار سایت نیروگاه',
    nameEn: 'Auto Site Weather Widget',
    canRemoveSafely: true,
  },
  {
    key: 'experimental.map3d',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'نقشه سه‌بعدی انبار (3D Map)',
    nameEn: '3D Parametric Warehouse Map',
    canRemoveSafely: true,
  },
  {
    key: 'experimental.ral_matcher',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'تشخیص رنگ RAL با دوربین',
    nameEn: 'Camera RAL Color Matcher',
    canRemoveSafely: true,
  },
  {
    key: 'experimental.ai_counting',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'شمارش تصویری هوشمند',
    nameEn: 'AI Visual Counting',
    canRemoveSafely: true,
  },
  {
    key: 'experimental.nfc',
    tier: 'experimental',
    phase: '8',
    group: 'experimental',
    nameFa: 'تگ‌گذاری NFC',
    nameEn: 'Web NFC Tagging',
    canRemoveSafely: true,
  },
] as const;

export const FeaturePresetSchema = z.enum(['simple', 'standard', 'full']);
export type FeaturePreset = z.infer<typeof FeaturePresetSchema>;

export const FeatureFlagsSchema = z.record(z.string(), z.boolean());
export type ResolvedFeatureFlags = Record<ModuleKey, boolean>;

const STANDARD_PLUGINS: readonly ModuleKey[] = [
  'plugins.guard_pre_entry',
  'labels.thermal',
  'control.resupply_debt',
  'workspace.hub',
  'tools.engineering',
  'yard.climate_logbook',
  'yard.preservation_cards',
];

export const FEATURE_PRESETS: Record<
  FeaturePreset,
  { nameFa: string; nameEn: string; enabledPlugins: readonly ModuleKey[] }
> = {
  simple: {
    nameFa: 'ساده (هسته اصلی)',
    nameEn: 'Simple (Core Only)',
    enabledPlugins: [],
  },
  standard: {
    nameFa: 'استاندارد نیروگاهی (پیش‌فرض نکا)',
    nameEn: 'Power-Plant Standard (NK Default)',
    enabledPlugins: STANDARD_PLUGINS,
  },
  full: {
    nameFa: 'پیشرفته کامل',
    nameEn: 'Full Suite',
    enabledPlugins: FEATURE_MODULES.filter(
      (m) => m.tier === 'plugin' && m.key !== 'forms.qr_on_forms',
    ).map((m) => m.key),
  },
};

export interface ResolveFeatureFlagsOptions {
  includeExperimental?: boolean;
}

export function resolveFeatureFlags(
  preset: FeaturePreset,
  overrides: Partial<Record<ModuleKey, boolean>> = {},
  options: ResolveFeatureFlagsOptions = {},
): ResolvedFeatureFlags {
  const includeExperimental = options.includeExperimental ?? false;
  const presetPlugins = new Set<ModuleKey>(FEATURE_PRESETS[preset].enabledPlugins);
  const resolved = {} as ResolvedFeatureFlags;

  for (const mod of FEATURE_MODULES) {
    if (mod.tier === 'core') {
      resolved[mod.key] = true;
      continue;
    }

    if (mod.tier === 'experimental') {
      const explicit = overrides[mod.key];
      if (explicit !== undefined) {
        resolved[mod.key] = includeExperimental ? explicit : false;
      } else {
        resolved[mod.key] = preset === 'full' && includeExperimental;
      }
      continue;
    }

    const baseEnabled = presetPlugins.has(mod.key);
    resolved[mod.key] = overrides[mod.key] ?? baseEnabled;
  }

  // Cascade dependencies until stable: disable any module whose dependency is OFF
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of FEATURE_MODULES) {
      if (!resolved[mod.key] || !mod.dependsOn || mod.dependsOn.length === 0) {
        continue;
      }
      for (const dep of mod.dependsOn) {
        if (!resolved[dep]) {
          resolved[mod.key] = false;
          changed = true;
          break;
        }
      }
    }
  }

  return resolved;
}

export function isModuleEnabled(flags: ResolvedFeatureFlags, key: ModuleKey): boolean {
  return Boolean(flags[key]);
}
