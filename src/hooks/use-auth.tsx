import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { PublicUser } from "@/lib/types";
import {
  login as authLogin,
  logout as authLogout,
  refreshSession,
  register as authRegister,
} from "@/lib/auth";

type AuthContextValue = {
  user: PublicUser | null;
  ready: boolean;
  login: (
    email: string,
    password: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  register: (
    name: string,
    email: string,
    password: string,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  logout: () => Promise<void>;
  refresh: () => Promise<boolean>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    const result = await refreshSession();
    if (!result) {
      setUser(null);
      return false;
    }
    setUser(result.user);
    return true;
  }, []);

  useEffect(() => {
    void (async () => {
      await refresh();
      setReady(true);
    })();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const result = await authLogin(email, password);
    if (!result.ok) return result;
    setUser(result.user);
    return { ok: true as const };
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const result = await authRegister(name, email, password);
      if (!result.ok) return result;
      setUser(result.user);
      return { ok: true as const };
    },
    [],
  );

  const logout = useCallback(async () => {
    await authLogout();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, login, register, logout, refresh }),
    [user, ready, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
