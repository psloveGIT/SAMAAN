import { z } from 'zod';

export const ThemeKeySchema = z.enum(['white-blue', 'navy-gold', 'black-silver', 'green-orange']);
export type ThemeKey = z.infer<typeof ThemeKeySchema>;

export const ThemeChoiceSchema = z.enum([
  'auto',
  'white-blue',
  'navy-gold',
  'black-silver',
  'green-orange',
]);
export type ThemeChoice = z.infer<typeof ThemeChoiceSchema>;

export const DensitySchema = z.enum(['compact', 'standard', 'touch']);
export type Density = z.infer<typeof DensitySchema>;

export const LanguageSchema = z.enum(['fa', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

export const DigitsStyleSchema = z.enum(['fa', 'latin']);
export type DigitsStyle = z.infer<typeof DigitsStyleSchema>;

export const ThousandsSeparatorSchema = z.enum(['٬', ',', 'none']);
export type ThousandsSeparator = z.infer<typeof ThousandsSeparatorSchema>;

export const CurrencyDisplaySchema = z.enum(['irr', 'toman', 'dual']);
export type CurrencyDisplay = z.infer<typeof CurrencyDisplaySchema>;

export const DateFormatStyleSchema = z.enum(['numeric', 'long']);
export type DateFormatStyle = z.infer<typeof DateFormatStyleSchema>;

export const AutoLockMinutesSchema = z.union([
  z.literal(5),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);
export type AutoLockMinutes = z.infer<typeof AutoLockMinutesSchema>;

export const LabelSizeSchema = z.enum([
  'a4_2x4',
  'thermal_50x30',
  'thermal_70x50',
  'thermal_100x70',
]);
export type LabelSize = z.infer<typeof LabelSizeSchema>;

export const PhotoQualitySchema = z.enum(['100KB', '150KB', '400KB']);
export type PhotoQuality = z.infer<typeof PhotoQualitySchema>;

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const EyeCareInnerSchema = z.object({
  enabled: z.boolean().catch(false),
  intensity: z.number().min(0).max(70).catch(30),
  scheduleEnabled: z.boolean().catch(false),
  start: z.string().regex(HHMM_REGEX).catch('18:00'),
  end: z.string().regex(HHMM_REGEX).catch('07:00'),
});

export const EyeCarePreferencesSchema = z.preprocess(
  (val) => (isPlainObject(val) ? val : {}),
  EyeCareInnerSchema,
);
export type EyeCarePreferences = z.infer<typeof EyeCareInnerSchema>;

const PreferencesInnerSchema = z.object({
  theme: ThemeChoiceSchema.catch('auto'),
  glassEnabled: z.boolean().catch(true),
  glassIntensity: z.number().min(0).max(100).catch(100),
  sunlight: z.boolean().catch(false),
  eyeCare: EyeCarePreferencesSchema,
  density: DensitySchema.catch('standard'),
  fontScale: z.number().min(0.85).max(1.3).catch(1),
  language: LanguageSchema.catch('fa'),
  digits: DigitsStyleSchema.catch('fa'),
  thousandsSeparator: ThousandsSeparatorSchema.catch('٬'),
  currency: CurrencyDisplaySchema.catch('irr'),
  dateFormat: DateFormatStyleSchema.catch('numeric'),
  dualDate: z.boolean().catch(false),
  tableGridlines: z.boolean().catch(true),
  zebra: z.boolean().catch(true),
  excelSafeCopy: z.boolean().catch(true),
  smartPaste: z.boolean().catch(true),
  autoLockMinutes: AutoLockMinutesSchema.catch(15),
  privacyBlur: z.boolean().catch(false),
  sidebarCollapsed: z.boolean().catch(false),
  labelSize: LabelSizeSchema.catch('a4_2x4'),
  fileNamePattern: z.string().min(3).max(120).catch('{Project}_{Form}_{No}_{Date}'),
  photoQuality: PhotoQualitySchema.catch('150KB'),
});

export const PreferencesSchema = z.preprocess(
  (val) => (isPlainObject(val) ? val : {}),
  PreferencesInnerSchema,
);
export type UserPreferences = z.infer<typeof PreferencesInnerSchema>;

export const DEFAULT_PREFERENCES: UserPreferences = PreferencesSchema.parse({});

/**
 * Safely parses unknown preference JSON, preserving every valid field
 * and falling back to safe defaults for missing or corrupted fields (never throws).
 */
export function parsePreferences(raw: unknown): UserPreferences {
  return PreferencesSchema.parse(raw);
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): ThemeKey {
  if (choice === 'auto') {
    return prefersDark ? 'navy-gold' : 'white-blue';
  }
  return choice;
}
