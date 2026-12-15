import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, onSessionChange, refreshSession } from './api';
import type { User } from './types';

type AuthStatus = 'checking' | 'signed-in' | 'signed-out' | 'error';

interface AuthValue {
  status: AuthStatus;
  user: User | null;
  /** Set when the session check itself failed (server down), as opposed to there being no session. */
  error: string | null;
  login: (input: { email: string; password: string }) => Promise<void>;
  register: (input: { name: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  /** Signs out every device, this one included. */
  logoutAll: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(
    () =>
      onSessionChange((next) => {
        setUser(next);
        setStatus(next ? 'signed-in' : 'signed-out');
      }),
    [],
  );

  // On load, the refresh cookie (if any) restores the session; the token itself was never stored.
  useEffect(() => {
    let live = true;
    refreshSession()
      .then((auth) => {
        if (!live) return;
        setError(null);
        setUser(auth?.user ?? null);
        setStatus(auth ? 'signed-in' : 'signed-out');
      })
      .catch((err: Error) => {
        if (!live) return;
        setError(err.message);
        setStatus('error');
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const login = useCallback(async (input: { email: string; password: string }) => {
    await api.login(input);
  }, []);
  const register = useCallback(async (input: { name: string; email: string; password: string }) => {
    await api.register(input);
  }, []);
  const logout = useCallback(async () => {
    await api.logout();
  }, []);
  const logoutAll = useCallback(async () => {
    await api.logoutAll();
  }, []);
  const retry = useCallback(() => {
    setStatus('checking');
    setAttempt((n) => n + 1);
  }, []);

  const value = useMemo(
    () => ({ status, user, error, login, register, logout, logoutAll, retry }),
    [status, user, error, login, register, logout, logoutAll, retry],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/** Only an internal path may be a redirect target, so ?next= can never send a visitor off-site. */
// eslint-disable-next-line react-refresh/only-export-components
export function safeNext(value: string | null | undefined, fallback = '/workspace'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}

export function FullPageStatus({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-status" role="status" aria-live="polite">
      <p className="page-status__title">{title}</p>
      {children}
    </div>
  );
}

/** Pages that need a session: a signed-out visitor goes to /login, which brings them back here after. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, error, retry } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <FullPageStatus title="Checking your session…" />;
  if (status === 'error') {
    return (
      <FullPageStatus title="We could not check your session.">
        <p className="muted">{error}</p>
        <button className="btn btn--secondary btn--sm" type="button" onClick={retry}>
          Try again
        </button>
      </FullPageStatus>
    );
  }
  if (status === 'signed-out') {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <>{children}</>;
}

/** Login and register: a signed-in visitor goes straight on. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <FullPageStatus title="Checking your session…" />;
  if (status === 'signed-in') {
    return <Navigate to={safeNext(new URLSearchParams(location.search).get('next'))} replace />;
  }
  return <>{children}</>;
}
