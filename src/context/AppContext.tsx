import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, getActiveProjectId, setActiveProjectId as persistActiveProjectId } from '../lib/api.ts';
import { clearOfflineSessionUser, syncOfflineSessionUser } from '../lib/browserEngine.ts';
import {
  runAutomated15MinBackupIfDirty,
  saveSnapshotToIndexedDb,
} from '../lib/indexedDbBackup.ts';
import {
  getProjectTimestamps,
  markProjectModifiedNow,
  requestPersistentStorage,
} from '../lib/multiStorageManager.ts';
import { isAutoBackupDue } from '../shared/offlineSync.ts';
import { cloneBuiltInEmployers, ensureDefaultEmployers, resolveEmployerProfile } from '../shared/employers.ts';
import type { ResolvedEmployerProfile } from '../shared/employers.ts';
import { formatIsoDate, formatTimestampByCalendar } from '../shared/jalali.ts';
import { getTranslations } from '../shared/i18n.ts';
import {
  DEFAULT_SHORTCUT_MAP,
  mergeUserShortcuts,
  normalizeCombo,
  type ShortcutActionId,
} from '../shared/shortcuts.ts';
import { applyThemeMetaToDocument } from '../shared/themeMeta.ts';
import type { HistoryStatus } from '../shared/undoHistory.ts';
import type {
  CalendarMode,
  DatabaseSnapshot,
  EmployerCustomConfig,
  EmployerId,
  EmployerProfile,
  Language,
  PlantAbbreviationPosition,
  ProjectInfo,
  ThemeMode,
  UserAccount,
  UserPreferences,
} from '../shared/types.ts';

const PREFS_STORAGE_KEY = 'samaan_user_preferences_v1';

const EMPTY_HISTORY_STATUS: HistoryStatus = {
  canUndo: false,
  canRedo: false,
  undoCount: 0,
  redoCount: 0,
  nextUndoLabelFa: null,
  nextUndoLabelEn: null,
  nextRedoLabelFa: null,
  nextRedoLabelEn: null,
  undoStack: [],
  redoStack: [],
};

const INITIAL_PREFS: UserPreferences = {
  language: 'fa',
  calendar: 'jalali',
  theme: 'light',
  eyeComfort: false,
  spellCheck: true,
  shortcuts: {},
};

function readStoredPrefs(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return INITIAL_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      language: parsed.language === 'en' ? 'en' : 'fa',
      calendar: parsed.calendar === 'gregorian' ? 'gregorian' : 'jalali',
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      eyeComfort: Boolean(parsed.eyeComfort),
      spellCheck: parsed.spellCheck !== false,
      shortcuts: parsed.shortcuts && typeof parsed.shortcuts === 'object' ? parsed.shortcuts : {},
    };
  } catch {
    return INITIAL_PREFS;
  }
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

interface AppContextValue {
  user: UserAccount | null;
  isSuperuser: boolean;
  needsSetup: boolean;
  loadingAuth: boolean;
  prefs: UserPreferences;
  t: ReturnType<typeof getTranslations>;
  projects: ProjectInfo[];
  employers: EmployerProfile[];
  activeProjectId: string;
  activeProject: ProjectInfo | null;
  activeEmployer: ResolvedEmployerProfile;
  refreshProjects: () => Promise<void>;
  refreshEmployers: () => Promise<void>;
  createEmployer: (input: Partial<EmployerProfile>) => Promise<EmployerProfile>;
  updateEmployer: (id: string, input: Partial<EmployerProfile>) => Promise<EmployerProfile>;
  deleteEmployer: (id: string) => Promise<void>;
  switchProject: (projectId: string) => Promise<void>;
  createProject: (input: {
    name: string;
    code?: string;
    plantAbbreviation?: string;
    usePlantAbbreviationInDocs?: boolean;
    plantAbbreviationPosition?: PlantAbbreviationPosition;
    contractRef?: string;
    employerId?: EmployerId;
    employerConfig?: EmployerCustomConfig;
    copyUsers?: boolean;
    autoSwitch?: boolean;
  }) => Promise<ProjectInfo>;
  renameProject: (
    id: string,
    input: {
      name?: string;
      code?: string;
      plantAbbreviation?: string;
      usePlantAbbreviationInDocs?: boolean;
      plantAbbreviationPosition?: PlantAbbreviationPosition;
      contractRef?: string;
      employerId?: EmployerId;
      employerConfig?: EmployerCustomConfig;
    },
  ) => Promise<ProjectInfo>;
  deleteProject: (id: string) => Promise<void>;
  setLanguage: (lang: Language) => void;
  setCalendar: (cal: CalendarMode) => void;
  setTheme: (theme: ThemeMode) => void;
  setEyeComfort: (enabled: boolean) => void;
  setSpellCheck: (enabled: boolean) => void;
  shortcuts: Record<ShortcutActionId, string>;
  setShortcut: (actionId: ShortcutActionId, combo: string, swapWithId?: ShortcutActionId) => void;
  resetShortcut: (actionId: ShortcutActionId) => void;
  resetAllShortcuts: () => void;
  historyStatus: HistoryStatus;
  historyBusy: boolean;
  refreshHistoryStatus: () => Promise<void>;
  performUndo: () => Promise<boolean>;
  performRedo: () => Promise<boolean>;
  refreshAuth: (options?: { silent?: boolean }) => Promise<void>;
  setAuthenticatedUser: (u: UserAccount | null) => void;
  logout: () => Promise<void>;
  formatDate: (isoOrRaw: string | undefined | null) => string;
  formatTimestamp: (isoTs: string | undefined | null) => string;
  notify: (type: ToastMessage['type'], text: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  triggerAutoSnapshot: (label: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [prefs, setPrefs] = useState<UserPreferences>(readStoredPrefs);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [employers, setEmployers] = useState<EmployerProfile[]>(() => cloneBuiltInEmployers());
  const [activeProjectId, setActiveProjectIdState] = useState<string>(() => getActiveProjectId());
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>(EMPTY_HISTORY_STATUS);
  const [historyBusy, setHistoryBusy] = useState(false);
  const autoSnapshotInFlightRef = useRef(false);

  const isSuperuser = useMemo(
    () => Boolean(user && (user.appRole === 'SUPERUSER' || (!user.appRole && user.role === 'admin'))),
    [user],
  );

  const applyDocumentPrefs = useCallback((p: UserPreferences) => {
    const root = document.documentElement;
    root.lang = p.language;
    root.dir = p.language === 'fa' ? 'rtl' : 'ltr';
    applyThemeMetaToDocument(p.theme, p.eyeComfort);
    root.setAttribute('spellcheck', p.spellCheck !== false ? 'true' : 'false');
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(p));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    applyDocumentPrefs(prefs);
  }, [prefs, applyDocumentPrefs]);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const res = await apiRequest<{ projects: ProjectInfo[]; activeProjectId: string }>('/api/projects');
      const list = (res.projects || []).map((p) => ({ ...p }));
      setProjects(list);
      const resolved =
        res.activeProjectId && list.some((p) => p.id === res.activeProjectId)
          ? res.activeProjectId
          : list[0]?.id || 'neka-md1';
      persistActiveProjectId(resolved);
      setActiveProjectIdState(resolved);
    } catch {
      // Ignore initial project fetch error
    }
  }, []);

  const refreshEmployers = useCallback(async () => {
    try {
      const res = await apiRequest<{ employers: EmployerProfile[] }>('/api/employers');
      setEmployers(ensureDefaultEmployers(res.employers || []).map((e) => ({ ...e })));
    } catch {
      // Keep built-in defaults if fetch fails
    }
  }, []);

  const refreshAuth = useCallback(async (options?: { silent?: boolean }) => {
    const isSilent = Boolean(options?.silent);
    if (!isSilent) {
      setLoadingAuth(true);
    }
    try {
      const [projRes, empRes, data] = await Promise.all([
        apiRequest<{ projects: ProjectInfo[]; activeProjectId: string }>('/api/projects').catch(() => null),
        apiRequest<{ employers: EmployerProfile[] }>('/api/employers').catch(() => null),
        apiRequest<{ needsSetup: boolean; user: UserAccount | null }>('/api/auth/status'),
      ]);
      const visibleProjects = (projRes?.projects || []).map((p) => ({ ...p }));
      const storedProject = getActiveProjectId();
      const resolvedProject =
        projRes && visibleProjects.length > 0
          ? visibleProjects.some((p) => p.id === projRes.activeProjectId)
            ? projRes.activeProjectId
            : visibleProjects.some((p) => p.id === storedProject)
              ? storedProject
              : visibleProjects[0].id
          : projRes?.activeProjectId || storedProject || 'neka-md1';
      if (projRes) {
        setProjects(visibleProjects);
        persistActiveProjectId(resolvedProject);
        setActiveProjectIdState(resolvedProject);
      }
      if (empRes) {
        setEmployers(ensureDefaultEmployers(empRes.employers || []).map((e) => ({ ...e })));
      }
      setNeedsSetup(data.needsSetup);
      setUser(data.user);
      if (data.user) {
        void syncOfflineSessionUser(data.user, resolvedProject);
      }
      if (data.user?.preferences) {
        const stored = localStorage.getItem(PREFS_STORAGE_KEY);
        if (!stored) {
          setPrefs(data.user.preferences);
        }
      }
    } catch {
      if (!isSilent) {
        setUser(null);
      }
    } finally {
      if (!isSilent) {
        setLoadingAuth(false);
      }
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const createEmployer = useCallback(async (input: Partial<EmployerProfile>) => {
    const res = await apiRequest<{ employer: EmployerProfile; employers: EmployerProfile[] }>('/api/employers', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setEmployers(ensureDefaultEmployers(res.employers || []).map((e) => ({ ...e })));
    return res.employer;
  }, []);

  const updateEmployer = useCallback(async (id: string, input: Partial<EmployerProfile>) => {
    const res = await apiRequest<{ employer: EmployerProfile; employers: EmployerProfile[] }>(
      `/api/employers/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
    setEmployers(ensureDefaultEmployers(res.employers || []).map((e) => ({ ...e })));
    return res.employer;
  }, []);

  const deleteEmployer = useCallback(
    async (id: string) => {
      const res = await apiRequest<{ ok: boolean; employers: EmployerProfile[] }>(
        `/api/employers/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        },
      );
      setEmployers(ensureDefaultEmployers(res.employers || []).map((e) => ({ ...e })));
      await refreshProjects();
    },
    [refreshProjects],
  );

  const switchProject = useCallback(
    async (projectId: string) => {
      const target = (projectId || 'neka-md1').trim() || 'neka-md1';
      persistActiveProjectId(target);
      setActiveProjectIdState(target);
      await refreshAuth();
    },
    [refreshAuth],
  );

  const createProject = useCallback(
    async (input: {
      name: string;
      code?: string;
      plantAbbreviation?: string;
      usePlantAbbreviationInDocs?: boolean;
      plantAbbreviationPosition?: PlantAbbreviationPosition;
      contractRef?: string;
      employerId?: EmployerId;
      employerConfig?: EmployerCustomConfig;
      copyUsers?: boolean;
      autoSwitch?: boolean;
    }) => {
      const res = await apiRequest<{ project: ProjectInfo; projects: ProjectInfo[] }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: input.name,
          code: input.code,
          plantAbbreviation: input.plantAbbreviation,
          usePlantAbbreviationInDocs: input.usePlantAbbreviationInDocs,
          plantAbbreviationPosition: input.plantAbbreviationPosition,
          contractRef: input.contractRef,
          employerId: input.employerId,
          employerConfig: input.employerConfig,
          copyUsers: Boolean(input.copyUsers),
        }),
      });
      setProjects((res.projects || []).map((p) => ({ ...p })));
      if (input.autoSwitch !== false) {
        await switchProject(res.project.id);
      }
      return res.project;
    },
    [switchProject],
  );

  const renameProject = useCallback(
    async (
      id: string,
      input: {
        name?: string;
        code?: string;
        plantAbbreviation?: string;
        usePlantAbbreviationInDocs?: boolean;
        plantAbbreviationPosition?: PlantAbbreviationPosition;
        contractRef?: string;
        employerId?: EmployerId;
        employerConfig?: EmployerCustomConfig;
      },
    ) => {
      const res = await apiRequest<{ project: ProjectInfo; projects: ProjectInfo[] }>(
        `/api/projects/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      );
      setProjects((res.projects || []).map((p) => ({ ...p })));
      return res.project;
    },
    [],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      const res = await apiRequest<{ ok: boolean; projects: ProjectInfo[] }>(
        `/api/projects/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        },
      );
      const remaining = (res.projects || []).map((p) => ({ ...p }));
      setProjects(remaining);
      if (activeProjectId === id) {
        await switchProject(remaining[0]?.id || 'neka-md1');
      }
    },
    [activeProjectId, switchProject],
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0] || null,
    [projects, activeProjectId],
  );

  const activeEmployer = useMemo(
    () => resolveEmployerProfile(activeProject, employers),
    [activeProject, employers],
  );

  const updatePrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        if (user) {
          apiRequest<{ user: UserAccount }>('/api/auth/preferences', {
            method: 'PATCH',
            body: JSON.stringify(next),
          }).catch(() => {});
        }
        return next;
      });
    },
    [user],
  );

  const setLanguage = useCallback((language: Language) => updatePrefs({ language }), [updatePrefs]);
  const setCalendar = useCallback((calendar: CalendarMode) => updatePrefs({ calendar }), [updatePrefs]);
  const setTheme = useCallback((theme: ThemeMode) => updatePrefs({ theme }), [updatePrefs]);
  const setEyeComfort = useCallback((eyeComfort: boolean) => updatePrefs({ eyeComfort }), [updatePrefs]);
  const setSpellCheck = useCallback((spellCheck: boolean) => updatePrefs({ spellCheck }), [updatePrefs]);

  const shortcuts = useMemo(() => mergeUserShortcuts(prefs.shortcuts), [prefs.shortcuts]);

  const setShortcut = useCallback(
    (actionId: ShortcutActionId, combo: string, swapWithId?: ShortcutActionId) => {
      const normalized = combo === '' ? '' : normalizeCombo(combo);
      setPrefs((prev) => {
        const currentEffective = mergeUserShortcuts(prev.shortcuts);
        const nextCustom: Record<string, string> = { ...(prev.shortcuts || {}) };
        if (swapWithId && swapWithId !== actionId) {
          const prevComboForAction = currentEffective[actionId] || '';
          if (prevComboForAction === DEFAULT_SHORTCUT_MAP[swapWithId]) {
            delete nextCustom[swapWithId];
          } else {
            nextCustom[swapWithId] = prevComboForAction;
          }
        }
        if (normalized === DEFAULT_SHORTCUT_MAP[actionId]) {
          delete nextCustom[actionId];
        } else {
          nextCustom[actionId] = normalized;
        }
        const next: UserPreferences = { ...prev, shortcuts: nextCustom };
        if (user) {
          apiRequest<{ user: UserAccount }>('/api/auth/preferences', {
            method: 'PATCH',
            body: JSON.stringify(next),
          }).catch(() => {});
        }
        return next;
      });
    },
    [user],
  );

  const resetShortcut = useCallback(
    (actionId: ShortcutActionId) => {
      setPrefs((prev) => {
        const nextCustom: Record<string, string> = { ...(prev.shortcuts || {}) };
        delete nextCustom[actionId];
        const next: UserPreferences = { ...prev, shortcuts: nextCustom };
        if (user) {
          apiRequest<{ user: UserAccount }>('/api/auth/preferences', {
            method: 'PATCH',
            body: JSON.stringify(next),
          }).catch(() => {});
        }
        return next;
      });
    },
    [user],
  );

  const resetAllShortcuts = useCallback(() => {
    updatePrefs({ shortcuts: {} });
  }, [updatePrefs]);

  const refreshHistoryStatus = useCallback(async () => {
    if (!user) {
      setHistoryStatus(EMPTY_HISTORY_STATUS);
      return;
    }
    try {
      const status = await apiRequest<HistoryStatus>('/api/history/status');
      setHistoryStatus(status);
    } catch {
      // ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    refreshHistoryStatus();
  }, [refreshHistoryStatus, activeProjectId]);

  useEffect(() => {
    if (!user) return;
    const onMutation = () => {
      void refreshHistoryStatus();
    };
    window.addEventListener('samaan:mutation-done', onMutation);
    return () => window.removeEventListener('samaan:mutation-done', onMutation);
  }, [user, refreshHistoryStatus]);

  const performUndo = useCallback(async (): Promise<boolean> => {
    if (!user || user.role === 'viewer' || historyBusy) return false;
    if (!historyStatus.canUndo) {
      notify(
        'info',
        prefs.language === 'fa' ? 'عملیاتی برای بازگردانی وجود ندارد.' : 'Nothing to undo.',
      );
      return false;
    }
    setHistoryBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        undone: { labelFa: string; labelEn: string };
        status: HistoryStatus;
      }>('/api/history/undo', { method: 'POST' });
      setHistoryStatus(res.status);
      window.dispatchEvent(new CustomEvent('samaan:history-applied', { detail: { direction: 'undo' } }));
      notify(
        'success',
        prefs.language === 'fa'
          ? `بازگردانی انجام شد: ${res.undone.labelFa}`
          : `Undone: ${res.undone.labelEn}`,
      );
      return true;
    } catch (err) {
      notify('warning', err instanceof Error ? err.message : 'Undo failed');
      await refreshHistoryStatus();
      return false;
    } finally {
      setHistoryBusy(false);
    }
  }, [user, historyBusy, historyStatus.canUndo, prefs.language, notify, refreshHistoryStatus]);

  const performRedo = useCallback(async (): Promise<boolean> => {
    if (!user || user.role === 'viewer' || historyBusy) return false;
    if (!historyStatus.canRedo) {
      notify(
        'info',
        prefs.language === 'fa' ? 'عملیاتی برای انجام مجدد وجود ندارد.' : 'Nothing to redo.',
      );
      return false;
    }
    setHistoryBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        redone: { labelFa: string; labelEn: string };
        status: HistoryStatus;
      }>('/api/history/redo', { method: 'POST' });
      setHistoryStatus(res.status);
      window.dispatchEvent(new CustomEvent('samaan:history-applied', { detail: { direction: 'redo' } }));
      notify(
        'success',
        prefs.language === 'fa'
          ? `انجام مجدد اعمال شد: ${res.redone.labelFa}`
          : `Redone: ${res.redone.labelEn}`,
      );
      return true;
    } catch (err) {
      notify('warning', err instanceof Error ? err.message : 'Redo failed');
      await refreshHistoryStatus();
      return false;
    } finally {
      setHistoryBusy(false);
    }
  }, [user, historyBusy, historyStatus.canRedo, prefs.language, notify, refreshHistoryStatus]);

  const setAuthenticatedUser = useCallback(
    (u: UserAccount | null) => {
      setUser(u);
      setNeedsSetup(false);
      if (u) {
        void syncOfflineSessionUser(u, activeProjectId);
        void refreshProjects();
        void refreshEmployers();
      } else {
        clearOfflineSessionUser();
      }
    },
    [activeProjectId, refreshProjects, refreshEmployers],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      clearOfflineSessionUser();
      setUser(null);
    }
  }, []);

  const formatDate = useCallback(
    (isoOrRaw: string | undefined | null) => {
      if (!isoOrRaw) return '';
      return formatIsoDate(isoOrRaw, prefs.calendar);
    },
    [prefs.calendar],
  );

  const formatTimestamp = useCallback(
    (isoTs: string | undefined | null) => {
      if (!isoTs) return '';
      return formatTimestampByCalendar(isoTs, prefs.calendar, prefs.language);
    },
    [prefs.calendar, prefs.language],
  );

  const triggerAutoSnapshot = useCallback(
    async (label: string) => {
      if (!user) return;
      try {
        // Lightweight dirty marker only; never download 20MB+ snapshots on every edit/import.
        await markProjectModifiedNow(activeProjectId);
        if (autoSnapshotInFlightRef.current) return;
        const timestamps = await getProjectTimestamps(activeProjectId);
        const nowMs = Date.now();
        if (
          !isAutoBackupDue({
            lastModifiedAt: nowMs,
            lastBackupAt: timestamps.lastBackupAt,
            nowMs,
          })
        ) {
          return;
        }
        autoSnapshotInFlightRef.current = true;
        try {
          const snapshot = await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
          await saveSnapshotToIndexedDb(snapshot, 'auto', label, activeProjectId);
        } finally {
          autoSnapshotInFlightRef.current = false;
        }
      } catch {
        // Silent background snapshot
      }
    },
    [user, activeProjectId],
  );

  // Request persistent storage on app startup and run automated 15-minute dirty-checked encrypted backup
  useEffect(() => {
    void requestPersistentStorage();
  }, []);

  useEffect(() => {
    if (!user) return;
    const checkAndRun15MinBackup = async () => {
      try {
        await runAutomated15MinBackupIfDirty(
          activeProjectId,
          async () => {
            try {
              return await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
            } catch {
              return null;
            }
          },
          prefs.language === 'fa' ? 'پشتیبان خودکار ۱۵ دقیقه‌ای' : 'Automated 15-Min Backup',
        );
      } catch {
        // Silent background scheduler
      }
    };
    // Poll every 60s; `runAutomated15MinBackupIfDirty` enforces both the dirty check
    // (`lastModifiedAt > lastBackupAt`) and the 15-minute (900,000 ms) interval strictly.
    const timer = setInterval(() => {
      void checkAndRun15MinBackup();
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [user, activeProjectId, prefs.language]);

  const t = useMemo(() => getTranslations(prefs.language), [prefs.language]);

  const contextValue = useMemo<AppContextValue>(
    () => ({
      user,
      isSuperuser,
      needsSetup,
      loadingAuth,
      prefs,
      t,
      projects,
      employers,
      activeProjectId,
      activeProject,
      activeEmployer,
      refreshProjects,
      refreshEmployers,
      createEmployer,
      updateEmployer,
      deleteEmployer,
      switchProject,
      createProject,
      renameProject,
      deleteProject,
      setLanguage,
      setCalendar,
      setTheme,
      setEyeComfort,
      setSpellCheck,
      shortcuts,
      setShortcut,
      resetShortcut,
      resetAllShortcuts,
      historyStatus,
      historyBusy,
      refreshHistoryStatus,
      performUndo,
      performRedo,
      refreshAuth,
      setAuthenticatedUser,
      logout,
      formatDate,
      formatTimestamp,
      notify,
      toasts,
      dismissToast,
      triggerAutoSnapshot,
    }),
    [
      user,
      isSuperuser,
      needsSetup,
      loadingAuth,
      prefs,
      t,
      projects,
      employers,
      activeProjectId,
      activeProject,
      activeEmployer,
      refreshProjects,
      refreshEmployers,
      createEmployer,
      updateEmployer,
      deleteEmployer,
      switchProject,
      createProject,
      renameProject,
      deleteProject,
      setLanguage,
      setCalendar,
      setTheme,
      setEyeComfort,
      setSpellCheck,
      shortcuts,
      setShortcut,
      resetShortcut,
      resetAllShortcuts,
      historyStatus,
      historyBusy,
      refreshHistoryStatus,
      performUndo,
      performRedo,
      refreshAuth,
      setAuthenticatedUser,
      logout,
      formatDate,
      formatTimestamp,
      notify,
      toasts,
      dismissToast,
      triggerAutoSnapshot,
    ],
  );

  return <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
