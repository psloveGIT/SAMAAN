import {
  parsePreferences,
  resolveTheme,
  type ThemeKey,
  type UserPreferences,
} from '@samaan/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { i18n } from '../i18n';
import { applyPreferencesToDocument } from './applyPreferences';
import { loadPreferences, parsePreferencesJson, savePreferences } from './storage';

export type PartialPreferencesUpdate = Partial<Omit<UserPreferences, 'eyeCare'>> & {
  eyeCare?: Partial<UserPreferences['eyeCare']>;
};

export interface PreferencesContextValue {
  prefs: UserPreferences;
  resolvedTheme: ThemeKey;
  prefersDark: boolean;
  setPrefs: (patch: PartialPreferencesUpdate) => void;
  resetPrefs: () => void;
  exportJson: () => string;
  importJson: (json: string) => boolean;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function detectPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefsState] = useState<UserPreferences>(() => loadPreferences());
  const [prefersDark, setPrefersDark] = useState<boolean>(() => detectPrefersDark());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setPrefersDark(event.matches);
    };
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
    };
  }, []);

  useEffect(() => {
    savePreferences(prefs);
    applyPreferencesToDocument(prefs, { prefersDark });
    if (i18n.language !== prefs.language) {
      void i18n.changeLanguage(prefs.language);
    }
  }, [prefs, prefersDark]);

  // Periodically re-evaluate Eye-Care night schedule every 60s
  useEffect(() => {
    if (!prefs.eyeCare.enabled || !prefs.eyeCare.scheduleEnabled) {
      return;
    }
    const timer = window.setInterval(() => {
      applyPreferencesToDocument(prefs, { prefersDark, now: new Date() });
    }, 60_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [prefs, prefersDark]);

  const setPrefs = useCallback((patch: PartialPreferencesUpdate) => {
    setPrefsState((prev) =>
      parsePreferences({
        ...prev,
        ...patch,
        eyeCare: patch.eyeCare ? { ...prev.eyeCare, ...patch.eyeCare } : prev.eyeCare,
      }),
    );
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefsState(parsePreferences({}));
  }, []);

  const exportJson = useCallback(() => JSON.stringify(prefs, null, 2), [prefs]);

  const importJson = useCallback((json: string) => {
    const parsed = parsePreferencesJson(json);
    if (!parsed.ok) return false;
    setPrefsState(parsed.prefs);
    return true;
  }, []);

  const resolvedTheme = useMemo(
    () => resolveTheme(prefs.theme, prefersDark),
    [prefs.theme, prefersDark],
  );

  const value = useMemo<PreferencesContextValue>(
    () => ({
      prefs,
      resolvedTheme,
      prefersDark,
      setPrefs,
      resetPrefs,
      exportJson,
      importJson,
    }),
    [prefs, resolvedTheme, prefersDark, setPrefs, resetPrefs, exportJson, importJson],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
