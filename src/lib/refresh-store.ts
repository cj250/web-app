type RefreshSession = {
  tokenHash: string;
  userId: string;
  issuedAt: number;
  expiresAt: number;
  lastUsedAt: number;
};

const refreshSessions = new Map<string, RefreshSession>();

async function hashRefreshToken(token: string): Promise<string> {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createRefreshSession(
  userId: string,
  token: string,
  expiresAt: number,
): Promise<void> {
  const tokenHash = await hashRefreshToken(token);
  refreshSessions.set(tokenHash, {
    tokenHash,
    userId,
    issuedAt: Date.now(),
    expiresAt,
    lastUsedAt: Date.now(),
  });
}

export async function findRefreshSession(token: string): Promise<RefreshSession | null> {
  const tokenHash = await hashRefreshToken(token);
  const session = refreshSessions.get(tokenHash) ?? null;
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    refreshSessions.delete(tokenHash);
    return null;
  }
  session.lastUsedAt = Date.now();
  return session;
}

export async function rotateRefreshSession(oldToken: string, newToken: string, expiresAt: number): Promise<boolean> {
  const oldHash = await hashRefreshToken(oldToken);
  const session = refreshSessions.get(oldHash);
  if (!session) return false;

  refreshSessions.delete(oldHash);
  const newHash = await hashRefreshToken(newToken);
  refreshSessions.set(newHash, {
    tokenHash: newHash,
    userId: session.userId,
    issuedAt: Date.now(),
    expiresAt,
    lastUsedAt: Date.now(),
  });

  return true;
}

export async function revokeRefreshSession(token: string): Promise<void> {
  const tokenHash = await hashRefreshToken(token);
  refreshSessions.delete(tokenHash);
}

export async function revokeRefreshSessionsForUser(userId: string): Promise<void> {
  for (const [key, session] of refreshSessions.entries()) {
    if (session.userId === userId) {
      refreshSessions.delete(key);
    }
  }
}
