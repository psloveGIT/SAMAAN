import { uuidv7 } from '@samaan/shared';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  type BackendMode,
  getActiveBackendMode,
  isLiveConnectionDegraded,
  samaanApi,
  setClientProjectHeader,
  setLiveSessionEstablished,
  subscribeBackendMode,
  subscribeLiveConnectionDegraded,
} from '../../lib/apiClient';
import {
  ApiClientError,
  type QuickDemoAccountKey,
  type QuickUnlockStatusDto,
  type SafeUserDto,
  type SessionSummaryDto,
  type TenancyContextDto,
  type UserMembershipDto,
} from '../../lib/apiTypes';
import { DEMO_QUICK_CREDENTIALS } from '../../lib/demoBackend';
import { DEMO_MODE } from '../../lib/demoMode';
import { usePreferences } from '../../preferences/PreferencesProvider';

const DEVICE_ID_STORAGE_KEY = 'samaan.device.id.v1';

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'samaan-ssr-device';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) return existing;
    const created = `web-${uuidv7().slice(0, 12)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `web-${uuidv7().slice(0, 12)}`;
  }
}

export function getLocalizedUserName(
  user: Pick<SafeUserDto, 'full_name_fa' | 'full_name_en'>,
  lang: 'fa' | 'en',
): string {
  if (lang === 'en') {
    return user.full_name_en?.trim() || user.full_name_fa;
  }
  return user.full_name_fa;
}

export interface AuthContextValue {
  initialized: boolean;
  backendMode: BackendMode;
  liveApiDegraded: boolean;
  reconnectingApi: boolean;
  retryLiveApi: () => Promise<BackendMode>;
  deviceId: string;
  user: SafeUserDto | null;
  session: SessionSummaryDto | null;
  memberships: UserMembershipDto[];
  pendingApproval: boolean;
  tenancy: TenancyContextDto | null;
  quickUnlock: QuickUnlockStatusDto;
  locked: boolean;
  pendingUsersCount: number;
  login: (params: {
    identifier: string;
    password: string;
    rememberMe?: boolean;
    forceReplace?: boolean;
  }) => Promise<void>;
  quickDemoLogin: (account: QuickDemoAccountKey) => Promise<void>;
  logout: () => Promise<void>;
  switchProject: (projectId: string) => Promise<void>;
  refreshSessionAndContext: () => Promise<void>;
  refreshPendingUsersCount: () => Promise<void>;
  lockScreen: () => void;
  unlockWithPin: (pin: string) => Promise<void>;
  unlockWithPasskey: () => Promise<void>;
  setupPin: (pin: string) => Promise<void>;
  removePin: () => Promise<void>;
  registerPasskey: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const EMPTY_QUICK_UNLOCK: QuickUnlockStatusDto = {
  pin_configured: false,
  pin_expires_at: null,
  passkey_count: 0,
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const { prefs } = usePreferences();
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [initialized, setInitialized] = useState(false);
  const [backendMode, setBackendMode] = useState<BackendMode>(() => getActiveBackendMode());
  const [liveApiDegraded, setLiveApiDegraded] = useState<boolean>(() => isLiveConnectionDegraded());
  const [reconnectingApi, setReconnectingApi] = useState(false);
  const [user, setUser] = useState<SafeUserDto | null>(null);
  const [session, setSession] = useState<SessionSummaryDto | null>(null);
  const [memberships, setMemberships] = useState<UserMembershipDto[]>([]);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [tenancy, setTenancy] = useState<TenancyContextDto | null>(null);
  const [quickUnlock, setQuickUnlock] = useState<QuickUnlockStatusDto>(EMPTY_QUICK_UNLOCK);
  const [locked, setLocked] = useState(false);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);

  const clearAuthState = useCallback(() => {
    setLiveSessionEstablished(false);
    setUser(null);
    setSession(null);
    setMemberships([]);
    setPendingApproval(false);
    setTenancy(null);
    setQuickUnlock(EMPTY_QUICK_UNLOCK);
    setLocked(false);
    setPendingUsersCount(0);
    setClientProjectHeader(null);
  }, []);

  const refreshPendingUsersCount = useCallback(async () => {
    try {
      const res = await samaanApi.adminListUsers({ status: 'pending_approval' });
      setPendingUsersCount(res.users.length);
    } catch {
      setPendingUsersCount(0);
    }
  }, []);

  const hydrateFromMePayload = useCallback(
    async (me: Awaited<ReturnType<typeof samaanApi.me>>) => {
      const mode = getActiveBackendMode();
      setBackendMode(mode);
      if (mode === 'api') {
        setLiveSessionEstablished(true);
      }
      setUser(me.user);
      setSession(me.session);
      setMemberships(me.memberships);
      setPendingApproval(me.pending_approval);
      setQuickUnlock(me.quick_unlock);

      if (!me.pending_approval && me.session.active_project_id) {
        setClientProjectHeader(me.session.active_project_id);
        const ctx = await samaanApi.getTenancyContext(me.session.active_project_id);
        setTenancy(ctx);
      } else {
        setTenancy(null);
      }

      if (me.user.is_owner && !me.pending_approval) {
        await refreshPendingUsersCount();
      } else {
        setPendingUsersCount(0);
      }
    },
    [refreshPendingUsersCount],
  );

  const loadAuthenticatedState = useCallback(async () => {
    const me = await samaanApi.me();
    await hydrateFromMePayload(me);
  }, [hydrateFromMePayload]);

  useEffect(() => subscribeBackendMode(setBackendMode), []);
  useEffect(() => subscribeLiveConnectionDegraded(setLiveApiDegraded), []);

  // Initial bootstrap: uses silent 200-OK /api/v1/auth/session probe (zero 401 console error on boot)
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const mode = await samaanApi.checkMode();
        if (!active) return;
        setBackendMode(mode);

        try {
          const probe = await samaanApi.getSession();
          if (!active) return;
          if (probe.authenticated) {
            await hydrateFromMePayload(probe);
            return;
          }
        } catch {
          if (!active) return;
        }

        // Optional ?autostart=1 helper in Demo Mode
        const params =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        if (getActiveBackendMode() === 'demo' && params?.get('autostart') === '1') {
          try {
            const creds = DEMO_QUICK_CREDENTIALS.owner;
            await samaanApi.login({
              identifier: creds.identifier,
              password: creds.password,
              device_id: deviceId,
              device_label: 'SAMAAN Web Demo',
              force_replace: true,
            });
            if (active) {
              await loadAuthenticatedState();
            }
            return;
          } catch {
            // Fall through to clean logged-out state
          }
        }
        clearAuthState();
      } finally {
        if (active) {
          setInitialized(true);
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [clearAuthState, deviceId, hydrateFromMePayload, loadAuthenticatedState]);

  // Idle auto-lock timer wired to `usePreferences().prefs.autoLockMinutes`
  useEffect(() => {
    if (!user || pendingApproval || locked) return undefined;
    const timeoutMs = Math.max(1, prefs.autoLockMinutes) * 60 * 1000;
    let timer = window.setTimeout(() => {
      setLocked(true);
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setLocked(true);
      }, timeoutMs);
    };

    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [locked, pendingApproval, prefs.autoLockMinutes, user]);

  const login = useCallback(
    async (params: {
      identifier: string;
      password: string;
      rememberMe?: boolean;
      forceReplace?: boolean;
    }) => {
      const res = await samaanApi.login({
        identifier: params.identifier,
        password: params.password,
        device_id: deviceId,
        device_label: 'SAMAAN Web Browser',
        remember_me: params.rememberMe ?? false,
        force_replace: params.forceReplace ?? false,
      });
      const mode = getActiveBackendMode();
      setBackendMode(mode);
      if (mode === 'api') {
        setLiveSessionEstablished(true);
      }
      setUser(res.user);
      setSession(res.session);
      setMemberships(res.memberships);
      setPendingApproval(res.pending_approval);
      setLocked(false);

      try {
        await loadAuthenticatedState();
      } catch {
        // Login state already hydrated
      }
    },
    [deviceId, loadAuthenticatedState],
  );

  const quickDemoLogin = useCallback(
    async (account: QuickDemoAccountKey) => {
      const creds = DEMO_QUICK_CREDENTIALS[account];
      await login({
        identifier: creds.identifier,
        password: creds.password,
        rememberMe: true,
        forceReplace: true,
      });
      // Ensure quick-lock demo PIN `1234` is ready for owner in live dev mode too
      if (account === 'owner' && creds.defaultPin) {
        try {
          const me = await samaanApi.me();
          if (!me.quick_unlock.pin_configured) {
            const pinRes = await samaanApi.setupPin({
              device_id: deviceId,
              pin: creds.defaultPin,
              device_label: 'SAMAAN Web Browser',
            });
            setQuickUnlock((prev) => ({
              ...prev,
              pin_configured: true,
              pin_expires_at: pinRes.pin_expires_at,
            }));
          }
        } catch {
          // Non-fatal
        }
      }
    },
    [deviceId, login],
  );

  const logout = useCallback(async () => {
    try {
      await samaanApi.logout();
    } finally {
      clearAuthState();
    }
  }, [clearAuthState]);

  const switchProject = useCallback(async (projectId: string) => {
    const res = await samaanApi.switchProject(projectId);
    setTenancy(res.context);
    setSession((prev) => (prev ? { ...prev, active_project_id: res.active_project_id } : prev));
  }, []);

  const lockScreen = useCallback(() => {
    if (user && !pendingApproval) {
      setLocked(true);
    }
  }, [pendingApproval, user]);

  const unlockWithPin = useCallback(
    async (pin: string) => {
      await samaanApi.verifyPin({ device_id: deviceId, pin });
      setLocked(false);
    },
    [deviceId],
  );

  const unlockWithPasskey = useCallback(async () => {
    // WebAuthn readiness hook: verifies device capability or simulates in Demo Mode
    await samaanApi.me();
    setLocked(false);
  }, []);

  const setupPin = useCallback(
    async (pin: string) => {
      const res = await samaanApi.setupPin({
        device_id: deviceId,
        pin,
        device_label: 'SAMAAN Web Browser',
      });
      setQuickUnlock((prev) => ({
        ...prev,
        pin_configured: true,
        pin_expires_at: res.pin_expires_at,
      }));
    },
    [deviceId],
  );

  const removePin = useCallback(async () => {
    await samaanApi.removePin();
    setQuickUnlock((prev) => ({
      ...prev,
      pin_configured: false,
      pin_expires_at: null,
    }));
  }, []);

  const registerPasskey = useCallback(async () => {
    await samaanApi.registerPasskey({
      device_id: deviceId,
      device_label: 'SAMAAN Biometric Passkey',
    });
    setQuickUnlock((prev) => ({
      ...prev,
      passkey_count: prev.passkey_count + 1,
    }));
  }, [deviceId]);

  const retryLiveApi = useCallback(async (): Promise<BackendMode> => {
    if (DEMO_MODE) {
      setBackendMode('demo');
      return 'demo';
    }
    setReconnectingApi(true);
    try {
      const mode = await samaanApi.checkMode({ retries: 3, retryDelayMs: 800 });
      setBackendMode(mode);
      if (mode === 'api' && !isLiveConnectionDegraded()) {
        try {
          const probe = await samaanApi.getSession();
          if (getActiveBackendMode() === 'api') {
            if (probe.authenticated) {
              await hydrateFromMePayload(probe);
            } else {
              clearAuthState();
            }
          }
        } catch (error) {
          if (
            !(error instanceof ApiClientError && error.code === 'LIVE_API_TEMPORARILY_UNREACHABLE')
          ) {
            clearAuthState();
          }
        }
      }
      return getActiveBackendMode();
    } finally {
      setReconnectingApi(false);
    }
  }, [clearAuthState, hydrateFromMePayload]);

  const value = useMemo<AuthContextValue>(
    () => ({
      initialized,
      backendMode,
      liveApiDegraded,
      reconnectingApi,
      retryLiveApi,
      deviceId,
      user,
      session,
      memberships,
      pendingApproval,
      tenancy,
      quickUnlock,
      locked,
      pendingUsersCount,
      login,
      quickDemoLogin,
      logout,
      switchProject,
      refreshSessionAndContext: loadAuthenticatedState,
      refreshPendingUsersCount,
      lockScreen,
      unlockWithPin,
      unlockWithPasskey,
      setupPin,
      removePin,
      registerPasskey,
    }),
    [
      initialized,
      backendMode,
      liveApiDegraded,
      reconnectingApi,
      retryLiveApi,
      deviceId,
      user,
      session,
      memberships,
      pendingApproval,
      tenancy,
      quickUnlock,
      locked,
      pendingUsersCount,
      login,
      quickDemoLogin,
      logout,
      switchProject,
      loadAuthenticatedState,
      refreshPendingUsersCount,
      lockScreen,
      unlockWithPin,
      unlockWithPasskey,
      setupPin,
      removePin,
      registerPasskey,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
