import type { PublicUser } from "./types";

// The HMAC secret is server-side only. It used to also be read from
// VITE_AUTH_TOKEN_SECRET on the client, but VITE_* values are inlined into
// the shipped JS bundle — shipping the signing secret to every browser would
// let anyone forge access tokens. The client never signs or verifies tokens,
// so it has no business knowing the secret. Fail hard in production if it is
// missing rather than silently falling back to a secret that is public in
// this repository.
const AUTH_TOKEN_SECRET = process.env.AUTH_TOKEN_SECRET;

if (
  typeof globalThis.window === "undefined" &&
  process.env.NODE_ENV === "production" &&
  !AUTH_TOKEN_SECRET
) {
  throw new Error(
    "AUTH_TOKEN_SECRET is required in production. Set it to a long random value (see .env.example).",
  );
}

// Development fallback keeps local setup friction-free, but it is a secret
// that is public in the repository, so warn loudly whenever it is used.
const AUTH_TOKEN_SECRET_VALUE = AUTH_TOKEN_SECRET ?? "dev-auth-token-secret";
if (
  typeof globalThis.window === "undefined" &&
  !AUTH_TOKEN_SECRET &&
  process.env.NODE_ENV !== "production"
) {
  console.warn(
    "[auth] AUTH_TOKEN_SECRET is not set; using the insecure development fallback. Tokens are NOT safe outside local development.",
  );
}

const REFRESH_TOKEN_NAME = "refresh_token.v1";
const ACCESS_TOKEN_EXPIRY_MS = 1000 * 60 * 15; // 15 minutes
const REFRESH_TOKEN_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const COOKIE_SECURE = process.env.NODE_ENV === "production";

const btoaImpl =
  typeof globalThis.btoa === "function"
    ? globalThis.btoa.bind(globalThis)
    : (value: string) => Buffer.from(value, "binary").toString("base64");

const atobImpl =
  typeof globalThis.atob === "function"
    ? globalThis.atob.bind(globalThis)
    : (value: string) => Buffer.from(value, "base64").toString("binary");

let currentAccessToken: string | null = null;

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function setAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export const SESSION_LOCAL_STORAGE_KEYS_V1 = [
  "session.v1",
  "auth.v1",
  "access_token.v1",
  "refresh_token.v1",
];

export function clearSessionV1LocalStorage(): void {
  if (typeof window === "undefined") return;
  for (const key of SESSION_LOCAL_STORAGE_KEYS_V1) {
    window.localStorage.removeItem(key);
  }
}

function toBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return btoaImpl(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.padEnd(
    value.length + ((4 - (value.length % 4)) % 4),
    "=",
  );
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atobImpl(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function getSigningKey() {
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(AUTH_TOKEN_SECRET_VALUE),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

async function signMessage(message: string): Promise<string> {
  const key = await getSigningKey();
  const encoder = new TextEncoder();
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return toBase64Url(signature);
}

async function verifySignature(
  message: string,
  signature: string,
): Promise<boolean> {
  const key = await getSigningKey();
  const encoder = new TextEncoder();
  return crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64Url(signature) as BufferSource,
    encoder.encode(message),
  );
}

export type AuthTokenPayload = PublicUser & {
  iat: number;
  exp: number;
};

// Shape of every successful login/register/refresh response. The refreshToken
// field only appears when the server's AUTH_DEV_FALLBACK flag is enabled
// (see src/server.ts); it must never be relied on in production.
export type AuthResponse = {
  user: PublicUser;
  accessToken: string;
  refreshToken?: string;
};

export async function createAccessToken(
  data: Omit<AuthTokenPayload, "iat" | "exp">,
): Promise<string> {
  const now = Date.now();
  const payload: AuthTokenPayload = {
    ...data,
    iat: now,
    exp: now + ACCESS_TOKEN_EXPIRY_MS,
  };
  const encoded = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  const signature = await signMessage(encoded);
  return `${encoded}.${signature}`;
}

export async function verifyAccessToken(
  token: string,
): Promise<AuthTokenPayload | null> {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  // Everything below can throw on attacker-controlled input (e.g. a signature
  // segment that isn't valid base64): a malformed token must yield `null`,
  // never an exception that would 500 the request.
  try {
    if (!(await verifySignature(encoded, signature))) return null;
    const decoded = new TextDecoder().decode(fromBase64Url(encoded));
    const payload = JSON.parse(decoded) as AuthTokenPayload;
    if (typeof payload.exp !== "number" || Date.now() > payload.exp)
      return null;
    return payload;
  } catch {
    return null;
  }
}

export async function createAuthToken(
  data: Omit<AuthTokenPayload, "iat" | "exp">,
): Promise<string> {
  return createAccessToken(data);
}

export async function verifyAuthToken(
  token: string,
): Promise<AuthTokenPayload | null> {
  return verifyAccessToken(token);
}

export function getAccessTokenFromHeader(
  header?: string | null,
): string | null {
  if (!header) return null;
  const parts = header.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer") return null;
  return parts[1];
}

export function getRefreshTokenFromCookie(
  cookieHeader?: string,
): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";").map((part) => part.trim());
  for (const pair of pairs) {
    const [name, value] = pair.split("=");
    if (name === REFRESH_TOKEN_NAME && value) {
      // A cookie value containing a bare "%" would make decodeURIComponent
      // throw; fall back to the raw value instead of crashing the request.
      return safeDecode(value.trim());
    }
  }
  return null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function createRefreshToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(64));
  return toBase64Url(bytes.buffer);
}

export function createRefreshCookie(token: string): string {
  const secure = COOKIE_SECURE ? " Secure;" : "";
  return `${REFRESH_TOKEN_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(
    REFRESH_TOKEN_MAX_AGE_MS / 1000,
  )}; SameSite=Lax; HttpOnly;${secure}`;
}

export function clearRefreshCookie(): string {
  const secure = COOKIE_SECURE ? " Secure;" : "";
  return `${REFRESH_TOKEN_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax; HttpOnly;${secure}`;
}

export function getPublicUserFromPayload(
  payload: AuthTokenPayload,
): PublicUser {
  return {
    id: payload.id,
    email: payload.email,
    name: payload.name,
    role: payload.role,
  };
}

// Dev-only fallback storage for environments where cookies are not shared
const FALLBACK_REFRESH_KEY = "refresh_token.fallback";

export function setFallbackRefreshToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token === null) {
    window.localStorage.removeItem(FALLBACK_REFRESH_KEY);
  } else {
    window.localStorage.setItem(FALLBACK_REFRESH_KEY, token);
  }
}

export function getFallbackRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(FALLBACK_REFRESH_KEY);
}

export function clearFallbackRefreshToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(FALLBACK_REFRESH_KEY);
}
