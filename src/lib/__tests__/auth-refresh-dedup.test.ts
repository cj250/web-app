import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Regression test for the "signed out on page refresh" bug: two components
// independently discovering a missing/expired access token at the same
// moment must not send two concurrent requests to /api/auth/refresh, since
// refresh tokens are single-use on the server and the second request would
// find its token already rotated out from under it.

describe("refreshSession de-duplication", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("window", globalThis);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("only sends one network request when called concurrently", async () => {
    let fetchCallCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetchCallCount += 1;
        // Simulate a slow server so both calls are genuinely in flight together.
        await new Promise((r) => setTimeout(r, 20));
        return {
          ok: true,
          json: async () => ({
            user: { id: "u1", email: "a@b.com", name: "A", role: "USER" },
            accessToken: "token-123",
          }),
        };
      }),
    );

    const { refreshSession } = await import("../auth");

    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);

    expect(fetchCallCount).toBe(1);
    expect(a?.accessToken).toBe("token-123");
    expect(b?.accessToken).toBe("token-123");
  });
});
