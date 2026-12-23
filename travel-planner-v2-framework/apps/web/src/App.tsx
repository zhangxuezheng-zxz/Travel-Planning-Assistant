import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from './features/shell/AppShell';
import AuthPage from './features/profile/AuthPage';
import { resumeSession, startSession, type AppSession } from './features/tour/tour';
import { createApiClient } from './lib/api-client';
import { createSessionClient } from './features/trip-create/session-client';
import {
  tripEntryFromPath,
  tripEntryPath,
  type TripEntry,
} from './features/trip-create/host-integration';

const auth = createSessionClient();
const PreferenceOnboarding = lazy(() => import('./features/profile/PreferenceOnboarding'));
const SESSION_KEY = 'travel:integration-session';
function persist(session: AppSession | null) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* 存储不可用时仍可使用内存会话。 */
  }
}

function clearAccountCache(id: string) {
  try {
    for (const storage of [localStorage, sessionStorage]) {
      for (const key of Object.keys(storage)) {
        if (key.startsWith('travel:') && key.split(':').includes(id)) storage.removeItem(key);
      }
    }
  } catch {
    /* Storage may be unavailable */
  }
}

export default function App() {
  const [session, setSession] = useState<AppSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [tripEntry, setTripEntry] = useState<TripEntry>(() =>
    tripEntryFromPath(window.location.pathname),
  );
  const navigateTrip = useCallback((entry: TripEntry) => {
    setTripEntry(entry);
    const path = tripEntryPath(entry);
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
  }, []);
  useEffect(() => {
    const pop = () => setTripEntry(tripEntryFromPath(window.location.pathname));
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        let saved: AppSession | null = null;
        try {
          saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
        } catch {
          /* Cookies can still work. */
        }
        let restored: AppSession | null = null;
        if (saved?.accessToken && Date.parse(saved.expiresAt) > Date.now()) {
          try {
            restored = resumeSession(saved, await auth.me(saved.accessToken));
          } catch (error) {
            if (!(error instanceof Error && 'status' in error && error.status === 401)) throw error;
          }
        }
        if (!restored) restored = (await auth.restore()).session;
        if (active) {
          setSession(restored);
          persist(restored);
        }
      } catch {
        if (active) setNotice('暂时无法恢复登录，请检查网络后刷新重试。');
      } finally {
        if (active) setChecking(false);
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, []);

  const token = session?.accessToken;
  const expiresAt = session?.expiresAt;
  const getAccessToken = useCallback(
    () => (token && expiresAt && Date.parse(expiresAt) > Date.now() ? token : null),
    [token, expiresAt],
  );
  const apiClient = useMemo(() => createApiClient({ getAccessToken }), [getAccessToken]);
  useEffect(() => {
    if (!expiresAt) return;
    const expired = () => {
      persist(null);
      setSession(null);
      setNotice('登录已过期，请重新登录。');
    };
    const timer = window.setTimeout(expired, Math.max(0, Date.parse(expiresAt) - Date.now()));
    window.addEventListener('travel:unauthenticated', expired);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('travel:unauthenticated', expired);
    };
  }, [expiresAt]);

  function finishSession(message: string, deleted = false) {
    if (deleted && session) clearAccountCache(session.user.id);
    persist(null);
    setSession(null);
    setNotice(message);
    setTripEntry({ view: 'list' });
    window.history.replaceState(null, '', '/');
  }

  useEffect(() => {
    if (!session) return;
    const receive = (event: StorageEvent) => {
      if (event.key !== 'travel:signout' || !event.newValue) return;
      const [id, action] = event.newValue.split(':');
      if (id === session.user.id)
        finishSession(action === 'deleted' ? '账号已注销。' : '已退出登录。', action === 'deleted');
    };
    window.addEventListener('storage', receive);
    return () => window.removeEventListener('storage', receive);
  }, [session]);

  function notifyTabs(action: 'deleted' | 'logout') {
    try {
      localStorage.setItem('travel:signout', `${session?.user.id}:${action}:${Date.now()}`);
      localStorage.removeItem('travel:signout');
    } catch {
      /* Server invalidation still applies. */
    }
  }
  async function signOut() {
    if (!token || signingOut) return;
    setSigningOut(true);
    try {
      await auth.logout(token);
      notifyTabs('logout');
      let message = '已退出登录。';
      try {
        message = sessionStorage.getItem('travel:auth-notice') || message;
        sessionStorage.removeItem('travel:auth-notice');
      } catch {
        /* Optional notice */
      }
      finishSession(message);
    } catch {
      // 服务器尚未确认撤销，保留界面供重试。
      setNotice('退出未完成，无法连接服务器，请稍后重试。');
    } finally {
      setSigningOut(false);
    }
  }

  if (checking)
    return (
      <main className="trip-login" role="status">
        正在检查登录状态…
      </main>
    );
  if (session?.firstLogin && session.user.onboardingCompleted === false)
    return (
      <>
        {notice && (
          <p className="auth-signout-notice" role="alert">
            {notice}
          </p>
        )}
        <Suspense
          fallback={
            <main className="trip-login" role="status">
              正在准备旅行偏好…
            </main>
          }
        >
          <PreferenceOnboarding
            key={session.user.id}
            user={session.user}
            client={apiClient}
            onSignOut={signOut}
            onComplete={(user) => {
              const updated = { ...session, user };
              persist(updated);
              setSession(updated);
              setNotice('');
            }}
          />
        </Suspense>
      </>
    );
  if (session)
    return (
      <>
        {notice && (
          <p className="auth-signout-notice" role="alert">
            {notice}
          </p>
        )}
        <AppShell
          key={session.user.id}
          user={session.user}
          firstLogin={session.firstLogin === true}
          getAccessToken={getAccessToken}
          client={apiClient}
          entry={tripEntry}
          onNavigate={navigateTrip}
          onSignOut={() => {
            void signOut();
          }}
          onAccountDeleted={(message) => {
            notifyTabs('deleted');
            finishSession(message, true);
          }}
          onUserUpdated={(user) => {
            setSession((current) => {
              if (!current) return null;
              const updated = { ...current, user };
              persist(updated);
              return updated;
            });
          }}
        />
      </>
    );
  return (
    <AuthPage
      notice={notice}
      onAuthenticated={(result, source) => {
        const current = startSession(result, source);
        persist(current);
        setSession(current);
        setNotice('');
      }}
    />
  );
}
