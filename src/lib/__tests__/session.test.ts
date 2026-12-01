import { beforeEach, describe, expect, it } from "vitest";

process.env.AUTH_TOKEN_SECRET = "session-test-secret";

let session: typeof import("../session");

beforeEach(async () => {
  // session.ts captures the secret at module load; a fresh import per file
  // is enough since we set the env before any import.
  session = await import("../session");
});

describe("access tokens", () => {
  it("round-trips a token through create and verify", async () => {
    const token = await session.createAccessToken({
      id: "u1",
      email: "a@b.com",
      name: "A",
      role: "USER",
    });
    const payload = await session.verifyAccessToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.id).toBe("u1");
    expect(payload?.role).toBe("USER");
  });

  it("rejects a tampered payload", async () => {
    const token = await session.createAccessToken({
      id: "u1",
      email: "a@b.com",
      name: "A",
      role: "USER",
    });
    const [encoded, signature] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({
        id: "u1",
        email: "a@b.com",
        name: "A",
        role: "ADMIN",
        iat: Date.now(),
        exp: Date.now() + 60_000,
      }),
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(
      await session.verifyAccessToken(`${forgedPayload}.${signature}`),
    ).toBeNull();
    expect(
      await session.verifyAccessToken(`${encoded}.bad-signature`),
    ).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const token = await session.createAccessToken({
      id: "u1",
      email: "a@b.com",
      name: "A",
      role: "USER",
    });
    // Patch the payload's exp to the past, keep the signature (tampered →
    // also rejected at signature time; to test expiry specifically, craft a
    // valid token with a past exp by signing manually).
    const payload = JSON.stringify({
      id: "u1",
      email: "a@b.com",
      name: "A",
      role: "USER",
      iat: Date.now() - 60_000,
      exp: Date.now() - 1_000,
    });
    const encoded = Buffer.from(payload)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    // Sign with the same secret the module uses.
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(process.env.AUTH_TOKEN_SECRET!),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(encoded),
    );
    const sig = Buffer.from(signature)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await session.verifyAccessToken(`${encoded}.${sig}`)).toBeNull();
    expect(token).toBeTruthy();
  });

  it("rejects malformed tokens", async () => {
    expect(await session.verifyAccessToken("")).toBeNull();
    expect(await session.verifyAccessToken("only-one-part")).toBeNull();
    expect(await session.verifyAccessToken("a.b.c")).toBeNull();
  });
});

describe("authorization header parsing", () => {
  it("reads Bearer tokens and rejects other shapes", () => {
    expect(session.getAccessTokenFromHeader("Bearer abc.def")).toBe("abc.def");
    expect(session.getAccessTokenFromHeader("Bearer")).toBeNull();
    expect(session.getAccessTokenFromHeader("Basic abc")).toBeNull();
    expect(session.getAccessTokenFromHeader("abc")).toBeNull();
    expect(session.getAccessTokenFromHeader(null)).toBeNull();
    expect(session.getAccessTokenFromHeader(undefined)).toBeNull();
  });
});

describe("refresh token cookie parsing", () => {
  it("extracts the refresh token cookie", () => {
    expect(
      session.getRefreshTokenFromCookie(
        "other=1; refresh_token.v1=abc%3Ddef; theme=dark",
      ),
    ).toBe("abc=def");
    expect(session.getRefreshTokenFromCookie("other=1")).toBeNull();
    expect(session.getRefreshTokenFromCookie(undefined)).toBeNull();
  });

  it("does not throw on a malformed percent-encoding in the cookie value", () => {
    // A bare "%" would make decodeURIComponent throw; the safe path must
    // fall back to the raw value instead of crashing the request.
    expect(
      session.getRefreshTokenFromCookie("refresh_token.v1=50%25broken"),
    ).toBe("50%broken");
    expect(session.getRefreshTokenFromCookie("refresh_token.v1=100%")).toBe(
      "100%",
    );
  });
});

describe("refresh token generation", () => {
  it("produces unique, high-entropy tokens", () => {
    const a = session.createRefreshToken();
    const b = session.createRefreshToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(60);
  });
});
