import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { resetTables, setupTestDb, type TestDb } from "./test-db";

let db: TestDb;
let refreshStore: typeof import("../refresh-store");

beforeAll(async () => {
  db = await setupTestDb();
  refreshStore = await import("../refresh-store");
});

afterAll(async () => {
  await db.cleanup();
});

beforeEach(async () => {
  await resetTables(db.prisma);
});

describe("refresh-store", () => {
  it("creates and finds a session", async () => {
    const user = await db.prisma.user.create({
      data: { email: "a@b.com", name: "A", passwordHash: "x" },
    });
    const token = "token-abc";
    await refreshStore.createRefreshSession(
      user.id,
      token,
      Date.now() + 60_000,
    );

    const session = await refreshStore.findRefreshSession(token);
    expect(session).not.toBeNull();
    expect(session?.userId).toBe(user.id);
  });

  it("returns null for unknown tokens", async () => {
    expect(await refreshStore.findRefreshSession("nope")).toBeNull();
  });

  it("treats expired tokens as invalid and cleans them up", async () => {
    const user = await db.prisma.user.create({
      data: { email: "a@b.com", name: "A", passwordHash: "x" },
    });
    const token = "token-expired";
    await refreshStore.createRefreshSession(user.id, token, Date.now() - 1000);

    expect(await refreshStore.findRefreshSession(token)).toBeNull();
    const rows = await db.prisma.refreshToken.findMany();
    expect(rows).toHaveLength(0);
  });

  it("rotates tokens atomically: old stops working, new works", async () => {
    const user = await db.prisma.user.create({
      data: { email: "a@b.com", name: "A", passwordHash: "x" },
    });
    await refreshStore.createRefreshSession(
      user.id,
      "old-token",
      Date.now() + 60_000,
    );

    const rotated = await refreshStore.rotateRefreshSession(
      "old-token",
      "new-token",
      Date.now() + 60_000,
    );
    expect(rotated).toBe(true);

    expect(await refreshStore.findRefreshSession("old-token")).toBeNull();
    const session = await refreshStore.findRefreshSession("new-token");
    expect(session?.userId).toBe(user.id);
  });

  it("rotate fails for unknown tokens", async () => {
    expect(
      await refreshStore.rotateRefreshSession(
        "ghost",
        "new-token",
        Date.now() + 60_000,
      ),
    ).toBe(false);
  });

  it("revokes a session and all sessions for a user", async () => {
    const user = await db.prisma.user.create({
      data: { email: "a@b.com", name: "A", passwordHash: "x" },
    });
    await refreshStore.createRefreshSession(
      user.id,
      "token-1",
      Date.now() + 60_000,
    );
    await refreshStore.createRefreshSession(
      user.id,
      "token-2",
      Date.now() + 60_000,
    );

    await refreshStore.revokeRefreshSession("token-1");
    expect(await refreshStore.findRefreshSession("token-1")).toBeNull();
    expect(await refreshStore.findRefreshSession("token-2")).not.toBeNull();

    await refreshStore.revokeRefreshSessionsForUser(user.id);
    expect(await refreshStore.findRefreshSession("token-2")).toBeNull();
  });
});
