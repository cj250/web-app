import type { PublicUser, UserRole } from "./types";
import { getAccessToken, setAccessToken, setFallbackRefreshToken, getFallbackRefreshToken, clearFallbackRefreshToken } from "./session";

export type AuthResult =
  | { ok: true; user: PublicUser }
  | { ok: false; error: string };

const AUTH_REFRESH_PATH = "/api/auth/refresh";
const AUTH_LOGIN_PATH = "/api/auth/login";
const AUTH_REGISTER_PATH = "/api/auth/register";
const AUTH_LOGOUT_PATH = "/api/auth/logout";

async function fetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });

  if (!response.ok) {
    let errorMessage = response.statusText;
    try {
      const body = await response.json();
      if (body && typeof body.error === "string") {
        errorMessage = body.error;
      }
    } catch {
      // if the body is not JSON, keep the status text
    }
    throw new Error(errorMessage);
  }

  return response.json();
}

// Multiple components can independently discover an expired/missing access
// token at nearly the same time (e.g. on a hard page refresh, before the
// initial session restore has finished). Refresh tokens are single-use and
// rotated on the server, so if two requests both try to redeem the same
// refresh token concurrently, only one succeeds and the other is signed out
// even though the session was actually still valid. Sharing one in-flight
// promise across all callers means only one request is ever sent.
let inFlightRefresh: Promise<{ user: PublicUser; accessToken: string } | null> | null = null;

export async function refreshSession(): Promise<{ user: PublicUser; accessToken: string } | null> {
  if (typeof window === "undefined") return null;
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      // Try cookie-based refresh first
      let data = null;
      try {
        data = await fetchJson<{ user: PublicUser; accessToken: string; refreshToken?: string }>(AUTH_REFRESH_PATH, {
          method: "POST",
        });
      } catch (err) {
        // If cookie-based refresh failed, try fallback token from localStorage (dev fallback)
        const fallback = getFallbackRefreshToken();
        if (!fallback) throw err;
        data = await fetchJson<{ user: PublicUser; accessToken: string; refreshToken?: string }>(AUTH_REFRESH_PATH, {
          method: "POST",
          body: JSON.stringify({ token: fallback }),
        });
      }

      setAccessToken(data.accessToken);
      if ((data as any).refreshToken) setFallbackRefreshToken((data as any).refreshToken);
      return data;
    } catch {
      setAccessToken(null);
      return null;
    }
  })();

  try {
    return await inFlightRefresh;
  } finally {
    inFlightRefresh = null;
  }
}

export async function login(email: string, password: string): Promise<AuthResult> {
  try {
    const data = await fetchJson<{ user: PublicUser; accessToken: string; refreshToken?: string }>(AUTH_LOGIN_PATH, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setAccessToken(data.accessToken);
    if ((data as any).refreshToken) setFallbackRefreshToken((data as any).refreshToken);
    return { ok: true, user: data.user };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Login failed." };
  }
}

export async function register(
  name: string,
  email: string,
  password: string,
): Promise<AuthResult> {
  try {
    const data = await fetchJson<{ user: PublicUser; accessToken: string; refreshToken?: string }>(AUTH_REGISTER_PATH, {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setAccessToken(data.accessToken);
    if ((data as any).refreshToken) setFallbackRefreshToken((data as any).refreshToken);
    return { ok: true, user: data.user };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Registration failed." };
  }
}

export async function logout(): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    await fetch(AUTH_LOGOUT_PATH, {
      method: "POST",
      credentials: "include",
    });
  } catch {
    // ignore network errors during logout
  }

  setAccessToken(null);
  clearFallbackRefreshToken();
}

export async function authFetch(input: RequestInfo, init: RequestInit = {}): Promise<Response> {
  const token = getAccessToken();
  const headers = new Headers(init.headers ?? {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(input, {
    ...init,
    credentials: "include",
    headers,
  });

  const requestUrl = typeof input === "string" ? input : input instanceof Request ? input.url : "";
  const isRefreshRequest = requestUrl.includes(AUTH_REFRESH_PATH);

  if (response.status === 401 && !isRefreshRequest) {
    const refreshed = await refreshSession();
    if (refreshed) {
      const retryHeaders = new Headers(init.headers ?? {});
      retryHeaders.set("Authorization", `Bearer ${refreshed.accessToken}`);
      return fetch(input, {
        ...init,
        credentials: "include",
        headers: retryHeaders,
      });
    }
  }

  return response;
}

export type { UserRole } from "./types";

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  EDITOR: "Editor",
  USER: "User",
};
