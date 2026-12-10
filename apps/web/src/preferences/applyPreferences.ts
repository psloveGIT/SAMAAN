import {
  isWithinDailyWindow,
  resolveTheme,
  type ThemeKey,
  tehranTimeHHmm,
  type UserPreferences,
} from '@samaan/shared';

const THEME_META_COLORS: Record<ThemeKey, string> = {
  'white-blue': '#F4F8FC',
  'navy-gold': '#081020',
  'black-silver': '#060709',
  'green-orange': '#071411',
};

export interface ApplyPreferencesContext {
  prefersDark: boolean;
  now?: Date;
}

export function isEyeCareActiveNow(prefs: UserPreferences, now: Date = new Date()): boolean {
  if (!prefs.eyeCare.enabled) {
    return false;
  }
  if (!prefs.eyeCare.scheduleEnabled) {
    return true;
  }
  return isWithinDailyWindow(tehranTimeHHmm(now), prefs.eyeCare.start, prefs.eyeCare.end);
}

export function applyPreferencesToDocument(
  prefs: UserPreferences,
  ctx: ApplyPreferencesContext,
): ThemeKey {
  const resolvedTheme = resolveTheme(prefs.theme, ctx.prefersDark);
  if (typeof document === 'undefined') {
    return resolvedTheme;
  }

  const root = document.documentElement;
  const isLight = prefs.sunlight || resolvedTheme === 'white-blue';

  root.lang = prefs.language;
  root.dir = prefs.language === 'fa' ? 'rtl' : 'ltr';
  root.dataset.theme = resolvedTheme;
  root.dataset.themeMode = isLight ? 'light' : 'dark';
  root.dataset.glass = prefs.glassEnabled && !prefs.sunlight ? 'on' : 'off';
  root.dataset.sunlight = prefs.sunlight ? 'on' : 'off';
  root.dataset.density = prefs.density;
  root.dataset.privacy = prefs.privacyBlur ? 'on' : 'off';
  root.dataset.privacyBlur = prefs.privacyBlur ? 'true' : 'false';

  const effectiveGlassStrength =
    prefs.sunlight || !prefs.glassEnabled
      ? 0
      : Math.max(0, Math.min(1, prefs.glassIntensity / 100));
  root.style.setProperty('--glass-strength', effectiveGlassStrength.toFixed(3));
  root.style.setProperty('--font-scale', prefs.fontScale.toFixed(2));

  // Natural optical Eye-Care calibration: max 0.24 alpha at 100% so 70% stays warm and crisp
  const eyeCareActive = isEyeCareActiveNow(prefs, ctx.now);
  const eyeCareOpacity = eyeCareActive ? (prefs.eyeCare.intensity / 100) * 0.24 : 0;
  root.style.setProperty('--eyecare-opacity', eyeCareOpacity.toFixed(3));

  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.content = prefs.sunlight ? '#FFFFFF' : THEME_META_COLORS[resolvedTheme];
  }

  document.title =
    prefs.language === 'fa'
      ? 'سمان — سامانه مدیریت انبارهای نیروگاهی'
      : 'SAMAAN — Power-Plant Warehouse Management';

  return resolvedTheme;
}
