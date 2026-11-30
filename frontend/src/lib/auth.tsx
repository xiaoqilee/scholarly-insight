// Accounts are stored by our own backend in SQLite. Signing in returns a session token,
// which we keep in localStorage and send as `Authorization: Bearer <token>`.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, setTokenGetter, type Me } from "./api";

const KEY = "si.session";

type AuthState = {
  ready: boolean;
  me: Me | null;
  signIn: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

function readToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null) {
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the session lasts until the tab closes */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(readToken);
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) {
      setMe(null);
      return;
    }
    try {
      setMe(await api.me());
    } catch (e) {
      // An expired or revoked session: forget it so the UI shows "Sign in".
      if ((e as { status?: number }).status === 401) {
        writeToken(null);
        setToken(null);
      }
      setMe(null);
    }
  }, [token]);

  useEffect(() => {
    setTokenGetter(async () => token);
    refresh().finally(() => setReady(true));
  }, [token, refresh]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      me,
      refresh,
      async signIn(email, password) {
        const r = await api.login(email, password);
        writeToken(r.token);
        setToken(r.token);
      },
      async register(email, password, displayName) {
        const r = await api.register(email, password, displayName);
        writeToken(r.token);
        setToken(r.token);
      },
      async signOut() {
        await api.logout().catch(() => {});
        writeToken(null);
        setToken(null);
        setMe(null);
      },
    }),
    [ready, me, refresh],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
