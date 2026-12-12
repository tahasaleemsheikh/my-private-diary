import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlansRes, SessionInfo, UserInfo } from '../../../shared/api';
import { CHANGED_EVENT, useDiary } from '../store';
import { ApiError, SyncApi, errorMessage, isApiError } from './api';
import {
  changePasswordEverywhere,
  deleteAccount as deleteAccountFlow,
  resetRecoveryEverywhere,
  signInExisting,
  signOut as signOutFlow,
  signUp as signUpFlow,
} from './account';
import { SyncEngine, type SyncResult } from './engine';
import { clearSession, loadSession, saveSession, type SyncSession } from './session';

export type SyncStatus = 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error' | 'needs-premium';

export interface SyncContextValue {
  status: SyncStatus;
  /** Signed-in user, as last reported by the server. */
  user: UserInfo | null;
  email: string | null;
  lastSyncAt: number | null;
  /** Human message for the last problem, or null. */
  error: string | null;
  /** Photo uploads stopped (storage full / file too large). */
  blobError: SyncResult['blobError'];
  /** True while the diary is unlocked and the session has been read. */
  ready: boolean;

  /** Client without a token (public endpoints such as plans). */
  publicApi: SyncApi;
  /** Client with this device's token, or null when signed out. */
  authedApi: SyncApi | null;

  syncNow(): Promise<SyncResult | null>;
  /** Returns the NEW recovery key to show the user. */
  signUp(email: string, diaryPassword: string): Promise<string>;
  signIn(email: string, password: string, confirmCombine: () => Promise<boolean>): Promise<{ combined: boolean }>;
  signOut(): Promise<void>;
  deleteAccount(password: string): Promise<void>;
  refreshUser(): Promise<UserInfo | null>;
  /** Changes the password here and, when signed in, on the account. */
  changePassword(current: string, next: string): Promise<void>;
  /** New recovery key here and, when signed in, on the account. */
  resetRecoveryKey(password: string): Promise<string>;
  listSessions(): Promise<SessionInfo[]>;
  revokeSession(id: string): Promise<void>;
  redeem(code: string): Promise<UserInfo>;
  plans(): Promise<PlansRes>;
}

const Ctx = createContext<SyncContextValue | null>(null);

export function useSync(): SyncContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync must be used inside <SyncProvider>');
  return v;
}

const AUTO_INTERVAL = 60_000;
const CHANGE_DEBOUNCE = 3_000;

export function SyncProvider({ children, api: apiProp }: { children: ReactNode; api?: SyncApi }) {
  const diary = useDiary();
  const { vault, status: diaryStatus, reload } = diary;
  const publicApi = useMemo(() => apiProp ?? new SyncApi(), [apiProp]);

  const [session, setSession] = useState<SyncSession | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SyncStatus>('signed-out');
  const [error, setError] = useState<string | null>(null);
  const [blobError, setBlobError] = useState<SyncResult['blobError']>(null);

  const engineRef = useRef<SyncEngine | null>(null);
  const sessionRef = useRef<SyncSession | null>(null);
  sessionRef.current = session;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  // Read the session whenever the diary opens; forget everything when it locks.
  useEffect(() => {
    if (!vault || diaryStatus !== 'unlocked') {
      engineRef.current = null;
      setSession(null);
      setReady(false);
      setStatus('signed-out');
      setError(null);
      setBlobError(null);
      return;
    }
    let alive = true;
    engineRef.current = new SyncEngine(vault, publicApi);
    void loadSession(vault).then((s) => {
      if (!alive) return;
      setSession(s);
      setStatus(s ? (s.user && !s.user.syncEnabled ? 'needs-premium' : 'idle') : 'signed-out');
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [vault, diaryStatus, publicApi]);

  const handleError = useCallback(
    async (e: unknown) => {
      if (isApiError(e, 'unauthorized') && vault) {
        await clearSession(vault).catch(() => {});
        setSession(null);
        setStatus('signed-out');
        setError('This device was signed out of your account. Sign in again to keep syncing.');
        return;
      }
      setStatus(isApiError(e, 'offline') ? 'offline' : 'error');
      setError(errorMessage(e));
    },
    [vault],
  );

  const syncNow = useCallback(async (): Promise<SyncResult | null> => {
    const engine = engineRef.current;
    if (!engine || !sessionRef.current) return null;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
      return null;
    }
    setStatus('syncing');
    try {
      const res = await engine.sync();
      setSession(res.session);
      setBlobError(res.blobError);
      setError(null);
      const premiumOff = res.needsPremium || (res.session.user ? !res.session.user.syncEnabled : false);
      setStatus(premiumOff ? 'needs-premium' : 'idle');
      if (res.changed > 0) await reloadRef.current();
      return res;
    } catch (e) {
      await handleError(e);
      return null;
    }
  }, [handleError]);

  const refreshUser = useCallback(async (): Promise<UserInfo | null> => {
    const s = sessionRef.current;
    if (!s || !vault) return null;
    try {
      const { user } = await publicApi.withToken(s.token).me();
      const latest = (await loadSession(vault)) ?? s;
      const next = { ...latest, user };
      await saveSession(vault, next);
      setSession(next);
      setStatus((st) => (st === 'syncing' ? st : user.syncEnabled ? 'idle' : 'needs-premium'));
      return user;
    } catch (e) {
      await handleError(e);
      return null;
    }
  }, [vault, publicApi, handleError]);

  // Automatic sync while unlocked and signed in.
  const signedIn = !!session;
  useEffect(() => {
    if (!ready || !signedIn) return;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void syncNow(), CHANGE_DEBOUNCE);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    const onOnline = () => void syncNow();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow();
    }, AUTO_INTERVAL);
    window.addEventListener(CHANGED_EVENT, soon);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    void syncNow();
    void refreshUser();
    return () => {
      clearTimeout(debounce);
      clearInterval(timer);
      window.removeEventListener(CHANGED_EVENT, soon);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [ready, signedIn, syncNow, refreshUser]);

  // Tapping a reminder notification while the app is open: go to the new-entry screen.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type === 'open' && d.url) {
        const hash = new URL(d.url).hash;
        if (hash) location.hash = hash;
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  const requireVault = useCallback(() => {
    if (!vault) throw new Error('The diary is locked');
    return vault;
  }, [vault]);

  const authedApi = useMemo(() => (session ? publicApi.withToken(session.token) : null), [session, publicApi]);

  const value = useMemo<SyncContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      email: session?.email ?? null,
      lastSyncAt: session?.lastSyncAt ?? null,
      error,
      blobError,
      ready,
      publicApi,
      authedApi,
      syncNow,
      refreshUser,

      async signUp(email, diaryPassword) {
        const v = requireVault();
        const { recoveryKey } = await signUpFlow(v, email, diaryPassword, { api: publicApi });
        setSession(await loadSession(v));
        setError(null);
        setStatus('idle');
        return recoveryKey;
      },

      async signIn(email, password, confirmCombine) {
        const v = requireVault();
        const res = await signInExisting(v, email, password, confirmCombine, { api: publicApi });
        setSession(await loadSession(v));
        setError(null);
        setStatus('idle');
        // Re-read: settings and records may have been re-encrypted or replaced.
        await reloadRef.current();
        return { combined: res.combined };
      },

      async signOut() {
        const v = requireVault();
        await signOutFlow(v, { api: publicApi });
        setSession(null);
        setStatus('signed-out');
        setError(null);
      },

      async deleteAccount(password) {
        const v = requireVault();
        await deleteAccountFlow(v, password, { api: publicApi });
        setSession(null);
        setStatus('signed-out');
        setError(null);
      },

      async changePassword(current, next) {
        await changePasswordEverywhere(requireVault(), current, next, { api: publicApi });
      },

      async resetRecoveryKey(password) {
        return resetRecoveryEverywhere(requireVault(), password, { api: publicApi });
      },

      async listSessions() {
        if (!authedApi) return [];
        return (await authedApi.sessions()).sessions;
      },

      async revokeSession(id) {
        if (!authedApi) throw new ApiError('Not signed in', 'unauthorized', 401);
        await authedApi.revokeSession(id);
      },

      async redeem(code) {
        if (!authedApi) throw new ApiError('Not signed in', 'unauthorized', 401);
        const { user } = await authedApi.redeem(code.trim());
        const v = requireVault();
        const latest = (await loadSession(v)) ?? sessionRef.current!;
        const next = { ...latest, user };
        await saveSession(v, next);
        setSession(next);
        setStatus(user.syncEnabled ? 'idle' : 'needs-premium');
        void syncNow();
        return user;
      },

      plans() {
        return publicApi.plans();
      },
    }),
    [status, session, error, blobError, ready, publicApi, authedApi, syncNow, refreshUser, requireVault],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
