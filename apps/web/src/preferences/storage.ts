import { DEFAULT_PREFERENCES, parsePreferences, type UserPreferences } from '@samaan/shared';

export const PREFERENCES_STORAGE_KEY = 'samaan.prefs.v1';

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFERENCES;
    }
    return parsePreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions cleanly
  }
}

export function parsePreferencesJson(
  json: string,
): { ok: true; prefs: UserPreferences } | { ok: false } {
  try {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return { ok: false };
    }
    return { ok: true, prefs: parsePreferences(raw) };
  } catch {
    return { ok: false };
  }
}
