import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// Integration tests for the /api/* handlers in src/server.ts. These run the
// real request pipeline against a temp SQLite database with the real
// migrations applied (see src/lib/__tests__/test-db.ts).

process.env.AUTH_TOKEN_SECRET = "test-auth-token-secret";

let server: { fetch: (request: Request) => Promise<Response> };
let testDb: Awaited<
  ReturnType<typeof import("./lib/__tests__/test-db").setupTestDb>
>;

type Json = Record<string, unknown>;

beforeAll(async () => {
  const { setupTestDb } = await import("./lib/__tests__/test-db");
  testDb = await setupTestDb();
  const mod = await import("./server");
  server = mod.default;
});

afterAll(async () => {
  await testDb.cleanup();
});

beforeEach(async () => {
  await testDb.prisma.user.deleteMany();
});

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.0.${ipCounter % 250}.${ipCounter % 250}`;
}

async function callApi(
  method: string,
  path: string,
  opts: {
    token?: string;
    cookie?: string;
    body?: unknown;
    ip?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; body: Json; headers: Headers }> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.token) headers["authorization"] = `Bearer ${opts.token}`;
  if (opts.cookie) headers["cookie"] = opts.cookie;
  if (opts.ip) headers["x-forwarded-for"] = opts.ip;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const request = new Request(`http://localhost${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const response = await server.fetch(request);
  const body = await response.json().catch(() => ({}) as Json);
  return { status: response.status, body, headers: response.headers };
}

function refreshCookieFrom(headers: Headers): string | null {
  const setCookie = headers.get("set-cookie");
  if (!setCookie) return null;
  const match = setCookie.match(/refresh_token\.v1=([^;]+)/);
  return match ? match[1] : null;
}

async function createUserAndToken(
  name: string,
  email: string,
  role: "ADMIN" | "EDITOR" | "USER",
): Promise<{ userId: string; token: string }> {
  const { createUser } = await import("./lib/users-store");
  const user = await createUser(name, email, "password123", role);
  if (!user) throw new Error(`Could not create user ${email}`);
  const { createAccessToken } = await import("./lib/session");
  const token = await createAccessToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });
  return { userId: user.id, token };
}

describe("auth", () => {
  it("registers a new user and returns a refresh cookie", async () => {
    const res = await callApi("POST", "/api/auth/register", {
      ip: nextIp(),
      body: { name: "Ada", email: "ada@example.com", password: "password123" },
    });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("ada@example.com");
    expect(res.body.user.role).toBe("USER");
    expect(res.headers.get("set-cookie")).toContain("refresh_token.v1=");
    // The refresh token is only exposed in the body with the explicit flag.
    expect(res.body.refreshToken).toBeUndefined();
  });

  it("rejects duplicate registration with 409", async () => {
    const body = {
      name: "Ada",
      email: "ada@example.com",
      password: "password123",
    };
    const first = await callApi("POST", "/api/auth/register", {
      ip: nextIp(),
      body,
    });
    expect(first.status).toBe(201);
    const second = await callApi("POST", "/api/auth/register", {
      ip: nextIp(),
      body,
    });
    expect(second.status).toBe(409);
  });

  it("rejects weak passwords and invalid emails", async () => {
    const weak = await callApi("POST", "/api/auth/register", {
      ip: nextIp(),
      body: { name: "A", email: "a@example.com", password: "short" },
    });
    expect(weak.status).toBe(400);
    const bad = await callApi("POST", "/api/auth/register", {
      ip: nextIp(),
      body: { name: "A", email: "not-an-email", password: "password123" },
    });
    expect(bad.status).toBe(400);
  });

  it("logs in with correct credentials and rejects wrong ones", async () => {
    await createUserAndToken("Ada", "ada@example.com", "USER");
    const bad = await callApi("POST", "/api/auth/login", {
      ip: nextIp(),
      body: { email: "ada@example.com", password: "wrong-password" },
    });
    expect(bad.status).toBe(401);

    const ok = await callApi("POST", "/api/auth/login", {
      ip: nextIp(),
      body: { email: "ada@example.com", password: "password123" },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(ok.headers.get("set-cookie")).toContain("refresh_token.v1=");
  });

  it("accepts a valid access token and rejects a forged one", async () => {
    const { token } = await createUserAndToken(
      "Ada",
      "ada@example.com",
      "USER",
    );
    const ok = await callApi("GET", "/api/tasks", { token });
    expect(ok.status).toBe(200);

    const [encoded] = token.split(".");
    const forged = await callApi("GET", "/api/tasks", {
      token: `${encoded}.forged-signature`,
    });
    expect(forged.status).toBe(401);
  });

  it("rotates refresh tokens and rejects reuse of the old one", async () => {
    await createUserAndToken("Ada", "ada@example.com", "USER");
    const login = await callApi("POST", "/api/auth/login", {
      ip: nextIp(),
      body: { email: "ada@example.com", password: "password123" },
    });
    const oldCookie = refreshCookieFrom(login.headers)!;
    expect(oldCookie).toBeTruthy();

    const session = await callApi("GET", "/api/auth/session", {
      cookie: `refresh_token.v1=${oldCookie}`,
    });
    expect(session.status).toBe(200);

    const refresh = await callApi("POST", "/api/auth/refresh", {
      cookie: `refresh_token.v1=${oldCookie}`,
    });
    expect(refresh.status).toBe(200);
    const newCookie = refreshCookieFrom(refresh.headers)!;
    expect(newCookie).not.toBe(oldCookie);

    // Reusing the rotated-out token must fail.
    const reuse = await callApi("POST", "/api/auth/refresh", {
      cookie: `refresh_token.v1=${oldCookie}`,
    });
    expect(reuse.status).toBe(401);

    // The new token works.
    const session2 = await callApi("GET", "/api/auth/session", {
      cookie: `refresh_token.v1=${newCookie}`,
    });
    expect(session2.status).toBe(200);
  });

  it("logout revokes the refresh session", async () => {
    await createUserAndToken("Ada", "ada@example.com", "USER");
    const login = await callApi("POST", "/api/auth/login", {
      ip: nextIp(),
      body: { email: "ada@example.com", password: "password123" },
    });
    const cookie = refreshCookieFrom(login.headers)!;

    const logout = await callApi("POST", "/api/auth/logout", {
      cookie: `refresh_token.v1=${cookie}`,
    });
    expect(logout.status).toBe(200);

    const refresh = await callApi("POST", "/api/auth/refresh", {
      cookie: `refresh_token.v1=${cookie}`,
    });
    expect(refresh.status).toBe(401);
  });

  it("returns 401 for refresh requests without a token", async () => {
    const res = await callApi("POST", "/api/auth/refresh", { ip: nextIp() });
    expect(res.status).toBe(401);
  });

  it("exposes the refresh token in the body only when AUTH_DEV_FALLBACK=true", async () => {
    await createUserAndToken("Ada", "ada@example.com", "USER");
    process.env.AUTH_DEV_FALLBACK = "true";
    try {
      const res = await callApi("POST", "/api/auth/login", {
        ip: nextIp(),
        body: { email: "ada@example.com", password: "password123" },
      });
      expect(res.status).toBe(200);
      expect(typeof res.body.refreshToken).toBe("string");
    } finally {
      delete process.env.AUTH_DEV_FALLBACK;
    }
  });

  it("rate limits repeated login attempts for one account", async () => {
    await createUserAndToken("Ada", "ada@example.com", "USER");
    const ip = nextIp();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      const res = await callApi("POST", "/api/auth/login", {
        ip,
        body: { email: "ada@example.com", password: "wrong-password" },
      });
      statuses.push(res.status);
    }
    // First five pass the per-account limit; the sixth is rejected.
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});

describe("tasks API", () => {
  it("creates a task assigned to the creator by default", async () => {
    const { token, userId } = await createUserAndToken(
      "Ada",
      "ada@example.com",
      "USER",
    );
    const res = await callApi("POST", "/api/tasks", {
      token,
      body: { title: "Fix feeder", priority: "high" },
    });
    expect(res.status).toBe(201);
    expect(res.body.task.assignees).toHaveLength(1);
    expect(res.body.task.assignees[0].userId).toBe(userId);
    expect(res.body.task.completionRate).toBe(0);
  });

  it("validates title length, description length, and dueDate", async () => {
    const { token } = await createUserAndToken(
      "Ada",
      "ada@example.com",
      "USER",
    );
    const longTitle = await callApi("POST", "/api/tasks", {
      token,
      body: { title: "x".repeat(141) },
    });
    expect(longTitle.status).toBe(400);
    const longDesc = await callApi("POST", "/api/tasks", {
      token,
      body: { title: "ok", description: "x".repeat(501) },
    });
    expect(longDesc.status).toBe(400);
    const badDue = await callApi("POST", "/api/tasks", {
      token,
      body: { title: "ok", dueDate: "soon" },
    });
    expect(badDue.status).toBe(400);
  });

  it("syncs assignee completion when status is changed through the task", async () => {
    const { token } = await createUserAndToken(
      "Ada",
      "ada@example.com",
      "USER",
    );
    const created = await callApi("POST", "/api/tasks", {
      token,
      body: { title: "Shared task", priority: "med" },
    });
    const taskId = created.body.task.id as string;

    const done = await callApi("PATCH", `/api/tasks/${taskId}`, {
      token,
      body: { status: "done" },
    });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe("done");
    expect(done.body.task.completionRate).toBe(1);
    expect(done.body.task.assignees[0].completed).toBe(true);

    // Flipping status back clears the completion flag again.
    const reopened = await callApi("PATCH", `/api/tasks/${taskId}`, {
      token,
      body: { status: "todo" },
    });
    expect(reopened.body.task.completionRate).toBe(0);
    expect(reopened.body.task.assignees[0].completed).toBe(false);
  });

  it("enforces ownership on update and delete", async () => {
    const a = await createUserAndToken("Ada", "ada@example.com", "USER");
    const b = await createUserAndToken("Bob", "bob@example.com", "USER");
    const created = await callApi("POST", "/api/tasks", {
      token: a.token,
      body: { title: "Ada's task" },
    });
    const taskId = created.body.task.id as string;

    const foreignPatch = await callApi("PATCH", `/api/tasks/${taskId}`, {
      token: b.token,
      body: { title: "hijacked" },
    });
    expect(foreignPatch.status).toBe(404);

    const foreignDelete = await callApi("DELETE", `/api/tasks/${taskId}`, {
      token: b.token,
    });
    expect(foreignDelete.status).toBe(404);

    const ownPatch = await callApi("PATCH", `/api/tasks/${taskId}`, {
      token: a.token,
      body: { title: "updated" },
    });
    expect(ownPatch.status).toBe(200);
  });

  it("clear-done removes the user's own completed tasks only", async () => {
    const a = await createUserAndToken("Ada", "ada@example.com", "USER");
    const b = await createUserAndToken("Bob", "bob@example.com", "USER");
    const created = await callApi("POST", "/api/tasks", {
      token: a.token,
      body: { title: "Ada's done task" },
    });
    const taskId = created.body.task.id as string;
    await callApi("PATCH", `/api/tasks/${taskId}`, {
      token: a.token,
      body: { status: "done" },
    });

    const cleared = await callApi("POST", "/api/tasks/clear-done", {
      token: a.token,
    });
    expect(cleared.status).toBe(200);

    const aTasks = await callApi("GET", "/api/tasks", { token: a.token });
    expect(aTasks.body.tasks.map((t: Json) => t.id)).not.toContain(taskId);

    // Bob's tasks are untouched by Ada's clear-done.
    const bTask = await callApi("POST", "/api/tasks", {
      token: b.token,
      body: { title: "Bob's task" },
    });
    await callApi("POST", "/api/tasks/clear-done", { token: a.token });
    const bTasks = await callApi("GET", "/api/tasks", { token: b.token });
    expect(bTasks.body.tasks.map((t: Json) => t.id)).toContain(
      bTask.body.task.id,
    );
  });

  it("only allows ADMIN/EDITOR to assign tasks to others, and validates assignees", async () => {
    const admin = await createUserAndToken("Root", "root@example.com", "ADMIN");
    const user = await createUserAndToken("Ada", "ada@example.com", "USER");
    const other = await createUserAndToken("Bob", "bob@example.com", "USER");

    // A plain user cannot assign to someone else.
    const ignored = await callApi("POST", "/api/tasks", {
      token: user.token,
      body: { title: "t", assigneeIds: [other.userId] },
    });
    expect(ignored.status).toBe(201);
    expect(ignored.body.task.assignees[0].userId).toBe(user.userId);

    // An admin can, but only to real users.
    const bad = await callApi("POST", "/api/tasks", {
      token: admin.token,
      body: { title: "t", assigneeIds: ["does-not-exist"] },
    });
    expect(bad.status).toBe(400);

    const good = await callApi("POST", "/api/tasks", {
      token: admin.token,
      body: { title: "t", assigneeIds: [other.userId] },
    });
    expect(good.status).toBe(201);
    expect(good.body.task.assignees[0].userId).toBe(other.userId);
  });

  it("enforces project membership when attaching tasks to a project", async () => {
    const a = await createUserAndToken("Ada", "ada@example.com", "USER");
    const b = await createUserAndToken("Bob", "bob@example.com", "USER");
    const admin = await createUserAndToken("Root", "root@example.com", "ADMIN");

    const project = await callApi("POST", "/api/projects", {
      token: a.token,
      body: { name: "Fault Response" },
    });
    const projectId = project.body.project.id as string;

    // Non-member is rejected.
    const denied = await callApi("POST", "/api/tasks", {
      token: b.token,
      body: { title: "t", projectId },
    });
    expect(denied.status).toBe(403);

    // The owner (a member) is accepted.
    const allowed = await callApi("POST", "/api/tasks", {
      token: a.token,
      body: { title: "t", projectId },
    });
    expect(allowed.status).toBe(201);

    // An admin may use any project.
    const adminTask = await callApi("POST", "/api/tasks", {
      token: admin.token,
      body: { title: "t", projectId },
    });
    expect(adminTask.status).toBe(201);

    // Moving a task into a project you're not a member of is rejected too.
    const created = await callApi("POST", "/api/tasks", {
      token: b.token,
      body: { title: "Bob task" },
    });
    const move = await callApi("PATCH", `/api/tasks/${created.body.task.id}`, {
      token: b.token,
      body: { projectId },
    });
    expect(move.status).toBe(403);
  });
});

describe("projects API", () => {
  it("creates, updates, and permissions", async () => {
    const a = await createUserAndToken("Ada", "ada@example.com", "USER");
    const b = await createUserAndToken("Bob", "bob@example.com", "USER");

    const created = await callApi("POST", "/api/projects", {
      token: a.token,
      body: { name: "Network Build", description: "Corridors" },
    });
    expect(created.status).toBe(201);
    const projectId = created.body.project.id as string;

    const foreignUpdate = await callApi("PATCH", `/api/projects/${projectId}`, {
      token: b.token,
      body: { name: "Hijacked" },
    });
    expect(foreignUpdate.status).toBe(404);

    const ownUpdate = await callApi("PATCH", `/api/projects/${projectId}`, {
      token: a.token,
      body: { status: "archived" },
    });
    expect(ownUpdate.status).toBe(200);
    expect(ownUpdate.body.project.status).toBe("archived");

    const fetched = await callApi("GET", `/api/projects/${projectId}`, {
      token: a.token,
    });
    expect(fetched.status).toBe(200);
  });

  it("manages membership", async () => {
    const a = await createUserAndToken("Ada", "ada@example.com", "USER");
    const b = await createUserAndToken("Bob", "bob@example.com", "USER");

    const project = await callApi("POST", "/api/projects", {
      token: a.token,
      body: { name: "New Connections" },
    });
    const projectId = project.body.project.id as string;

    const add = await callApi("POST", `/api/projects/${projectId}/members`, {
      token: a.token,
      body: { userIds: [b.userId] },
    });
    expect(add.status).toBe(200);
    expect(add.body.project.members.map((m: Json) => m.userId)).toContain(
      b.userId,
    );

    // A non-owner cannot manage membership.
    const denied = await callApi("POST", `/api/projects/${projectId}/members`, {
      token: b.token,
      body: { userIds: [a.userId] },
    });
    expect(denied.status).toBe(404);

    const remove = await callApi(
      "DELETE",
      `/api/projects/${projectId}/members/${b.userId}`,
      { token: a.token },
    );
    expect(remove.status).toBe(200);
    expect(
      remove.body.project.members.map((m: Json) => m.userId),
    ).not.toContain(b.userId);

    // The owner cannot be removed from their own project.
    const ownerRemove = await callApi(
      "DELETE",
      `/api/projects/${projectId}/members/${a.userId}`,
      { token: a.token },
    );
    expect(ownerRemove.status).toBe(404);
  });
});

describe("transformers API", () => {
  it("requires auth, restricts writes to ADMIN/EDITOR, and supports update/delete", async () => {
    const editor = await createUserAndToken("Eve", "eve@example.com", "EDITOR");
    const user = await createUserAndToken("Ada", "ada@example.com", "USER");

    const unauth = await callApi("GET", "/api/transformers");
    expect(unauth.status).toBe(401);

    const denied = await callApi("POST", "/api/transformers", {
      token: user.token,
      body: {
        serialNumber: "TRF-1",
        name: "Test",
        location: "Here",
        district: "Kampala",
        ratingKva: 100,
      },
    });
    expect(denied.status).toBe(403);

    const created = await callApi("POST", "/api/transformers", {
      token: editor.token,
      body: {
        serialNumber: "TRF-1",
        name: "Kawempe 315",
        location: "Kawempe",
        district: "Kampala",
        ratingKva: 315,
        status: "active",
      },
    });
    expect(created.status).toBe(201);
    const id = created.body.transformer.id as string;

    const duplicate = await callApi("POST", "/api/transformers", {
      token: editor.token,
      body: {
        serialNumber: "TRF-1",
        name: "Duplicate",
        location: "X",
        district: "Y",
        ratingKva: 1,
      },
    });
    expect(duplicate.status).toBe(409);

    const updated = await callApi("PATCH", `/api/transformers/${id}`, {
      token: editor.token,
      body: { status: "offline", lastInspectedAt: Date.now() },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.transformer.status).toBe("offline");
    expect(updated.body.transformer.lastInspectedAt).toBeTruthy();

    const invalid = await callApi("PATCH", `/api/transformers/${id}`, {
      token: editor.token,
      body: { ratingKva: -5 },
    });
    expect(invalid.status).toBe(400);

    const removed = await callApi("DELETE", `/api/transformers/${id}`, {
      token: editor.token,
    });
    expect(removed.status).toBe(200);

    const list = await callApi("GET", "/api/transformers", {
      token: editor.token,
    });
    expect(list.body.transformers.map((t: Json) => t.id)).not.toContain(id);
  });
});

describe("activity and admin APIs", () => {
  it("activity requires ADMIN/EDITOR", async () => {
    const editor = await createUserAndToken("Eve", "eve@example.com", "EDITOR");
    const user = await createUserAndToken("Ada", "ada@example.com", "USER");

    const denied = await callApi("GET", "/api/activity", { token: user.token });
    expect(denied.status).toBe(403);

    // Perform an action that gets logged, then read the log.
    await callApi("POST", "/api/transformers", {
      token: editor.token,
      body: {
        serialNumber: "TRF-9",
        name: "T",
        location: "L",
        district: "D",
        ratingKva: 50,
      },
    });
    const ok = await callApi("GET", "/api/activity", { token: editor.token });
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body.entries)).toBe(true);
    expect(
      ok.body.entries.some((e: Json) => e.action === "transformer.created"),
    ).toBe(true);
  });

  it("user list is shared with EDITORs but role changes are ADMIN-only", async () => {
    const admin = await createUserAndToken("Root", "root@example.com", "ADMIN");
    const editor = await createUserAndToken("Eve", "eve@example.com", "EDITOR");
    const user = await createUserAndToken("Ada", "ada@example.com", "USER");

    const denied = await callApi("GET", "/api/users", { token: user.token });
    expect(denied.status).toBe(403);

    const list = await callApi("GET", "/api/users", { token: editor.token });
    expect(list.status).toBe(200);
    expect(list.body.users.length).toBe(3);

    // EDITOR cannot change roles.
    const editorChange = await callApi(
      "POST",
      `/api/users/${admin.userId}/role`,
      {
        token: editor.token,
        body: { role: "USER" },
      },
    );
    expect(editorChange.status).toBe(403);

    // ADMIN can change a non-admin's role.
    const adminChange = await callApi(
      "POST",
      `/api/users/${user.userId}/role`,
      {
        token: admin.token,
        body: { role: "EDITOR" },
      },
    );
    expect(adminChange.status).toBe(200);
    expect(adminChange.body.user.role).toBe("EDITOR");

    // The last ADMIN cannot be demoted.
    const demoteAdmin = await callApi(
      "POST",
      `/api/users/${admin.userId}/role`,
      {
        token: admin.token,
        body: { role: "USER" },
      },
    );
    expect(demoteAdmin.status).toBe(400);
  });

  it("can demote an admin when another admin remains", async () => {
    const admin1 = await createUserAndToken(
      "Root1",
      "root1@example.com",
      "ADMIN",
    );
    const admin2 = await createUserAndToken(
      "Root2",
      "root2@example.com",
      "ADMIN",
    );
    const demoted = await callApi("POST", `/api/users/${admin2.userId}/role`, {
      token: admin1.token,
      body: { role: "USER" },
    });
    expect(demoted.status).toBe(200);
    expect(demoted.body.user.role).toBe("USER");
  });
});

describe("dev reset endpoint", () => {
  it("is blocked without the dev token and works with it", async () => {
    const blocked = await callApi("POST", "/api/reset", { ip: nextIp() });
    expect(blocked.status).toBe(403);

    process.env.DEV_RESET_TOKEN = "test-reset-token";
    try {
      const res = await callApi("POST", "/api/reset", {
        ip: nextIp(),
        headers: { "x-dev-reset-token": "test-reset-token" },
      });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);

      const login = await callApi("POST", "/api/auth/login", {
        ip: nextIp(),
        body: { email: "admin@uedcl.co.ug", password: "admin123" },
      });
      expect(login.status).toBe(200);
      expect(login.body.user.role).toBe("ADMIN");
    } finally {
      delete process.env.DEV_RESET_TOKEN;
    }
  });
});

describe("normalizeCatastrophicSsrResponse", () => {
  it("replaces the h3-swallowed 500 body with the error page", async () => {
    const { normalizeCatastrophicSsrResponse } = await import("./server");
    const swallowed = new Response(
      JSON.stringify({ unhandled: true, message: "HTTPError" }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
    const normalized = await normalizeCatastrophicSsrResponse(swallowed);
    expect(normalized.status).toBe(500);
    expect(normalized.headers.get("content-type")).toContain("text/html");
  });

  it("passes through normal responses untouched", async () => {
    const { normalizeCatastrophicSsrResponse } = await import("./server");
    const notFound = new Response(JSON.stringify({ error: "Not found." }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
    const passed = await normalizeCatastrophicSsrResponse(notFound);
    expect(passed.status).toBe(404);
    expect(passed.headers.get("content-type")).toContain("application/json");

    const htmlError = new Response("<h1>boom</h1>", {
      status: 500,
      headers: { "content-type": "text/html" },
    });
    const passedHtml = await normalizeCatastrophicSsrResponse(htmlError);
    expect(passedHtml.status).toBe(500);
  });
});
