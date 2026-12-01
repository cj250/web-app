import { prisma } from "./prisma";

// Expired tokens are also removed lazily on lookup (see findRefreshSession),
// but this catches ones that are never looked up again (e.g. a user who
// never returns) so the table doesn't grow unbounded over time.
setInterval(
  () => {
    prisma.refreshToken
      .deleteMany({ where: { expiresAt: { lt: new Date() } } })
      .catch(() => {});
  },
  60 * 60 * 1000,
).unref?.();

type RefreshSession = {
  tokenHash: string;
  userId: string;
  issuedAt: number;
  expiresAt: number;
  lastUsedAt: number;
};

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
  await prisma.refreshToken.create({
    data: {
      tokenHash,
      userId,
      expiresAt: new Date(expiresAt),
    },
  });
}

export async function findRefreshSession(
  token: string,
): Promise<RefreshSession | null> {
  const tokenHash = await hashRefreshToken(token);
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!record) return null;

  if (Date.now() > record.expiresAt.getTime()) {
    // Expired — clean it up and treat it as not found.
    await prisma.refreshToken.delete({ where: { tokenHash } }).catch(() => {});
    return null;
  }

  const updated = await prisma.refreshToken.update({
    where: { tokenHash },
    data: { lastUsedAt: new Date() },
  });

  return {
    tokenHash: updated.tokenHash,
    userId: updated.userId,
    issuedAt: updated.issuedAt.getTime(),
    expiresAt: updated.expiresAt.getTime(),
    lastUsedAt: updated.lastUsedAt.getTime(),
  };
}

export async function rotateRefreshSession(
  oldToken: string,
  newToken: string,
  expiresAt: number,
): Promise<boolean> {
  const oldHash = await hashRefreshToken(oldToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: oldHash },
  });
  if (!existing) return false;

  const newHash = await hashRefreshToken(newToken);

  // Delete-then-create in a single transaction so a lookup between the two
  // steps can never see a state where neither token is valid.
  await prisma.$transaction([
    prisma.refreshToken.delete({ where: { tokenHash: oldHash } }),
    prisma.refreshToken.create({
      data: {
        tokenHash: newHash,
        userId: existing.userId,
        expiresAt: new Date(expiresAt),
      },
    }),
  ]);

  return true;
}

export async function revokeRefreshSession(token: string): Promise<void> {
  const tokenHash = await hashRefreshToken(token);
  await prisma.refreshToken.delete({ where: { tokenHash } }).catch(() => {});
}

export async function revokeRefreshSessionsForUser(
  userId: string,
): Promise<void> {
  await prisma.refreshToken.deleteMany({ where: { userId } });
}
