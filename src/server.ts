import "dotenv/config";
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  createAccessToken,
  verifyAccessToken,
  getAccessTokenFromHeader,
  getRefreshTokenFromCookie,
  createRefreshToken,
  createRefreshCookie,
  clearRefreshCookie,
  getPublicUserFromPayload,
  type AuthResponse,
} from "./lib/session";
import {
  createRefreshSession,
  findRefreshSession,
  rotateRefreshSession,
  revokeRefreshSession,
} from "./lib/refresh-store";
import { prisma } from "./lib/prisma";
import {
  findUserByEmail,
  verifyUserPassword,
  createUser,
  getAllUsers,
  updateUserRole,
  getPublicUserById,
  findUsersByIds,
  countAdmins,
  findUserById,
} from "./lib/users-store";
import {
  listTasksForUser,
  listAllTasks,
  createTask,
  updateTask,
  deleteTask,
  clearDoneTasks,
  addAssignees,
  removeAssignee,
  setAssigneeCompletion,
  type TaskStatus,
  type Priority,
} from "./lib/tasks-store";
import {
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
  addMembers,
  removeMember,
  isProjectMember,
} from "./lib/projects-store";
import { logActivity, listActivity } from "./lib/activity-log";
import { checkRateLimit, getClientIp } from "./lib/rate-limit";
import { isValidEmail, passwordIssue, nameIssue } from "./lib/validation";
import { withSecurityHeaders } from "./lib/security";

type ServerEntry = {
  fetch: (
    request: Request,
    env: unknown,
    ctx: unknown,
  ) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json; charset=utf-8" },
    ...init,
  });
}

const MAX_TASK_TITLE = 140;
const MAX_TASK_DESCRIPTION = 500;

// Shared validation for a task payload's project reference: the project must
// exist, and a plain USER may only attach tasks to projects they belong to
// (ADMIN/EDITOR may use any project).
async function checkProjectRef(
  projectId: string,
  userId: string,
  role: string,
): Promise<Response | null> {
  const project = await getProject(projectId);
  if (!project) {
    return jsonResponse({ error: "Project not found." }, { status: 404 });
  }
  if (role !== "ADMIN" && role !== "EDITOR") {
    const member = await isProjectMember(projectId, userId);
    if (!member) {
      return jsonResponse(
        { error: "You don't have access to that project." },
        { status: 403 },
      );
    }
  }
  return null;
}

function badTaskPayload(error: string): Response {
  return jsonResponse({ error }, { status: 400 });
}

// Single place that resolves the caller from either a Bearer access token or
// the refresh-token cookie. requireUser/requireAdmin are thin wrappers so
// every handler enforces auth the same way.
async function authenticate(request: Request) {
  const headerToken = getAccessTokenFromHeader(
    request.headers.get("authorization"),
  );
  if (headerToken) {
    const payload = await verifyAccessToken(headerToken);
    if (payload) return payload;
  }

  // Fallback to refresh-token cookie based session
  const refreshToken = getRefreshTokenFromCookie(
    request.headers.get("cookie") ?? undefined,
  );
  if (!refreshToken) return null;
  const session = await findRefreshSession(refreshToken);
  if (!session) return null;
  const user = await getPublicUserById(session.userId);
  if (!user) return null;
  // Return a minimal payload compatible with AuthTokenPayload
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    iat: Date.now(),
    exp: Date.now() + 1000,
  };
}

async function requireUser(request: Request) {
  return authenticate(request);
}

async function requireAdmin(request: Request) {
  const auth = await authenticate(request);
  if (!auth || auth.role !== "ADMIN") return null;
  return auth;
}

async function handleAuthLogin(request: Request) {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`login:${ip}`, 10, 60_000)) {
      return jsonResponse(
        {
          error: "Too many login attempts. Please wait a minute and try again.",
        },
        { status: 429 },
      );
    }

    const body = await request.json();
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return jsonResponse(
        { error: "Email and password are required." },
        { status: 400 },
      );
    }
    if (!isValidEmail(email)) {
      return jsonResponse(
        { error: "Enter a valid email address." },
        { status: 400 },
      );
    }

    // Limit per IP and per account: an attacker spoofing IPs (or spreading
    // attempts across many IPs) is still capped per email address.
    if (!checkRateLimit(`login:email:${email}`, 5, 60_000)) {
      return jsonResponse(
        {
          error: "Too many login attempts. Please wait a minute and try again.",
        },
        { status: 429 },
      );
    }

    const user = await findUserByEmail(email);
    if (!user || !(await verifyUserPassword(user, password))) {
      return jsonResponse(
        { error: "Invalid email or password." },
        { status: 401 },
      );
    }

    void logActivity({
      userId: user.id,
      action: "user.login",
      entityType: "User",
      entityId: user.id,
    });

    const accessToken = await createAccessToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as "ADMIN" | "EDITOR" | "USER",
    });
    const refreshToken = createRefreshToken();
    await createRefreshSession(
      user.id,
      refreshToken,
      Date.now() + 1000 * 60 * 60 * 24 * 7,
    );

    // In development (only when AUTH_DEV_FALLBACK=true, never on NODE_ENV
    // alone) include the raw refresh token in the response body as a fallback
    // so the client can store it when cookies can't be shared across ports.
    const respBody: AuthResponse = {
      user: getPublicUserFromPayload((await verifyAccessToken(accessToken))!),
      accessToken,
    };
    if (process.env.AUTH_DEV_FALLBACK === "true")
      respBody.refreshToken = refreshToken;

    return new Response(JSON.stringify(respBody), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": createRefreshCookie(refreshToken),
      },
    });
  } catch {
    return jsonResponse({ error: "Unable to log in." }, { status: 500 });
  }
}

async function handleAuthRegister(request: Request) {
  try {
    const ip = getClientIp(request);
    if (!checkRateLimit(`register:${ip}`, 5, 60_000)) {
      return jsonResponse(
        {
          error:
            "Too many registration attempts. Please wait a minute and try again.",
        },
        { status: 429 },
      );
    }

    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!name || !email || !password) {
      return jsonResponse(
        { error: "Name, email, and password are required." },
        { status: 400 },
      );
    }
    if (!isValidEmail(email)) {
      return jsonResponse(
        { error: "Enter a valid email address." },
        { status: 400 },
      );
    }
    const nameErr = nameIssue(name);
    if (nameErr) return jsonResponse({ error: nameErr }, { status: 400 });
    const pwErr = passwordIssue(password);
    if (pwErr) return jsonResponse({ error: pwErr }, { status: 400 });

    const user = await createUser(name, email, password);
    if (!user) {
      return jsonResponse(
        { error: "A user with that email already exists." },
        { status: 409 },
      );
    }

    void logActivity({
      userId: user.id,
      action: "user.registered",
      entityType: "User",
      entityId: user.id,
    });

    const accessToken = await createAccessToken({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });
    const refreshToken = createRefreshToken();
    await createRefreshSession(
      user.id,
      refreshToken,
      Date.now() + 1000 * 60 * 60 * 24 * 7,
    );

    const respBody: AuthResponse = { user, accessToken };
    if (process.env.AUTH_DEV_FALLBACK === "true")
      respBody.refreshToken = refreshToken;

    return new Response(JSON.stringify(respBody), {
      status: 201,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": createRefreshCookie(refreshToken),
      },
    });
  } catch (error) {
    console.error("Auth register error:", error);
    return jsonResponse({ error: "Unable to register." }, { status: 500 });
  }
}

async function handleAuthRefresh(request: Request) {
  // Refresh tokens are high-entropy, but the JSON-body fallback (dev only)
  // still deserves a cap so it can't be hammered.
  const ip = getClientIp(request);
  if (!checkRateLimit(`refresh:${ip}`, 30, 60_000)) {
    return new Response(JSON.stringify({ error: "Too many requests." }), {
      status: 429,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  // Accept refresh token from cookie (preferred) or JSON body (dev fallback)
  let token = getRefreshTokenFromCookie(
    request.headers.get("cookie") ?? undefined,
  );
  if (!token) {
    try {
      const parsed = await request.json();
      if (typeof parsed?.token === "string") token = parsed.token;
    } catch {
      // ignore parse errors
    }
  }

  if (!token) {
    return new Response(JSON.stringify({ error: "Unauthorized." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const session = await findRefreshSession(token);
  if (!session) {
    return new Response(JSON.stringify({ error: "Unauthorized." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const user = await getPublicUserById(session.userId);
  if (!user) {
    await revokeRefreshSession(token);
    return new Response(JSON.stringify({ error: "Unauthorized." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const accessToken = await createAccessToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  });
  const refreshToken = createRefreshToken();
  const rotated = await rotateRefreshSession(
    token,
    refreshToken,
    Date.now() + 1000 * 60 * 60 * 24 * 7,
  );
  if (!rotated) {
    await revokeRefreshSession(token);
    return new Response(JSON.stringify({ error: "Unauthorized." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const respBody: AuthResponse = { user, accessToken };
  if (process.env.AUTH_DEV_FALLBACK === "true")
    respBody.refreshToken = refreshToken;

  return new Response(JSON.stringify(respBody), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "Set-Cookie": createRefreshCookie(refreshToken),
    },
  });
}

async function handleAuthLogout(request: Request) {
  const refreshToken = getRefreshTokenFromCookie(
    request.headers.get("cookie") ?? undefined,
  );
  if (refreshToken) {
    await revokeRefreshSession(refreshToken);
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "Set-Cookie": clearRefreshCookie(),
    },
  });
}

async function handleAuthSession(request: Request) {
  const token = getRefreshTokenFromCookie(
    request.headers.get("cookie") ?? undefined,
  );
  if (!token) {
    return new Response(JSON.stringify({ error: "Not authenticated." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const session = await findRefreshSession(token);
  if (!session) {
    return new Response(JSON.stringify({ error: "Not authenticated." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  const user = await getPublicUserById(session.userId);
  if (!user) {
    return new Response(JSON.stringify({ error: "Not authenticated." }), {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Set-Cookie": clearRefreshCookie(),
      },
    });
  }

  return jsonResponse({ user });
}

async function handleReset(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Not found." }, { status: 404 });
  }

  if (process.env.NODE_ENV === "production") {
    return jsonResponse(
      { error: "Reset is disabled in production." },
      { status: 403 },
    );
  }

  // Even in development, require a token set in .env so this can't be
  // triggered by any page/script that merely knows the URL.
  const devSecret = process.env.DEV_RESET_TOKEN;
  if (!devSecret || request.headers.get("x-dev-reset-token") !== devSecret) {
    return jsonResponse(
      { error: "Missing or invalid dev reset token." },
      { status: 403 },
    );
  }

  try {
    await prisma.user.deleteMany({});
    // Same accounts as prisma/seed.ts — keep the two in sync so the demo
    // credentials are identical no matter which path reseeds the DB.
    const admin = await createUser(
      "Admin User",
      "admin@uedcl.co.ug",
      "admin123",
      "ADMIN",
    );
    const user = await createUser(
      "Default User",
      "engineer@uedcl.co.ug",
      "user123",
      "USER",
    );
    const editor = await createUser(
      "Editor User",
      "editor@uedcl.co.ug",
      "editor123",
      "EDITOR",
    );

    return jsonResponse({
      ok: true,
      users: [admin, user, editor].filter(Boolean),
    });
  } catch (error) {
    console.error("Reset error:", error);
    return jsonResponse({ error: "Unable to reset data." }, { status: 500 });
  }
}

async function handleAdminUsers(request: Request, url: URL) {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Access denied." }, { status: 403 });
  }
  // Listing users is shared by ADMIN/EDITOR; changing roles is ADMIN-only
  // so an EDITOR can never promote themselves (or demote the last ADMIN).
  if (auth.role !== "ADMIN" && auth.role !== "EDITOR") {
    return jsonResponse({ error: "Access denied." }, { status: 403 });
  }

  if (request.method === "GET") {
    return jsonResponse({ users: await getAllUsers() });
  }

  const parts = url.pathname.split("/");
  if (request.method === "POST" && parts.length === 5 && parts[4] === "role") {
    if (auth.role !== "ADMIN") {
      return jsonResponse(
        { error: "Only admins can change user roles." },
        { status: 403 },
      );
    }
    const userId = parts[3];
    try {
      const body = await request.json();
      const role = body.role;
      if (role !== "ADMIN" && role !== "USER" && role !== "EDITOR") {
        return jsonResponse({ error: "Invalid role." }, { status: 400 });
      }
      const target = await findUserById(userId);
      if (!target) {
        return jsonResponse({ error: "User not found." }, { status: 404 });
      }
      // Never let the last ADMIN be demoted, otherwise the system could be
      // locked out of its own admin panel.
      if (target.role === "ADMIN" && role !== "ADMIN") {
        const adminCount = await countAdmins();
        if (adminCount <= 1) {
          return jsonResponse(
            { error: "Cannot demote the last admin." },
            { status: 400 },
          );
        }
      }
      const updated = await updateUserRole(userId, role);
      if (!updated) {
        return jsonResponse({ error: "User not found." }, { status: 404 });
      }
      void logActivity({
        userId: auth.id,
        action: "user.role_changed",
        entityType: "User",
        entityId: userId,
        metadata: { newRole: role },
      });
      return jsonResponse({ user: updated });
    } catch (err) {
      console.error("Unable to update role:", err);
      return jsonResponse({ error: "Unable to update role." }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleTasks(request: Request, url: URL): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "GET") {
    const projectId = url.searchParams.get("projectId") ?? undefined;
    const tasks =
      (auth.role === "ADMIN" || auth.role === "EDITOR") &&
      url.searchParams.get("all") === "true"
        ? await listAllTasks({ projectId })
        : await listTasksForUser(auth.id, { projectId });
    return jsonResponse({ tasks });
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        return jsonResponse({ error: "Title is required." }, { status: 400 });
      }
      if (title.length > MAX_TASK_TITLE) {
        return badTaskPayload(
          `Title must be ${MAX_TASK_TITLE} characters or fewer.`,
        );
      }
      const description =
        typeof body.description === "string" ? body.description : undefined;
      if (description && description.length > MAX_TASK_DESCRIPTION) {
        return badTaskPayload(
          `Description must be ${MAX_TASK_DESCRIPTION} characters or fewer.`,
        );
      }
      if (
        body.dueDate !== undefined &&
        body.dueDate !== null &&
        (typeof body.dueDate !== "number" || !Number.isFinite(body.dueDate))
      ) {
        return badTaskPayload("A valid due date is required.");
      }
      const priority: Priority =
        body.priority === "low" || body.priority === "high"
          ? body.priority
          : "med";
      const status: TaskStatus | undefined =
        body.status === "todo" ||
        body.status === "in_progress" ||
        body.status === "done"
          ? body.status
          : undefined;
      // Only ADMIN/EDITOR can assign a task to people other than themselves,
      // and can assign to more than one person at once.
      let assigneeIds: string[] | undefined;
      if (auth.role === "ADMIN" || auth.role === "EDITOR") {
        if (Array.isArray(body.assigneeIds)) {
          assigneeIds = body.assigneeIds.filter(
            (v: unknown) => typeof v === "string",
          );
        } else if (typeof body.userId === "string") {
          assigneeIds = [body.userId];
        }
        if (assigneeIds && assigneeIds.length > 0) {
          const found = await findUsersByIds(assigneeIds);
          if (found.length !== new Set(assigneeIds).size) {
            return badTaskPayload("One or more assignees do not exist.");
          }
        }
      }
      const projectId =
        typeof body.projectId === "string" ? body.projectId : null;
      if (projectId) {
        const projectError = await checkProjectRef(
          projectId,
          auth.id,
          auth.role,
        );
        if (projectError) return projectError;
      }
      const task = await createTask(auth.id, {
        title,
        status,
        priority,
        dueDate: typeof body.dueDate === "number" ? body.dueDate : undefined,
        category: typeof body.category === "string" ? body.category : undefined,
        description,
        projectId,
        assigneeIds,
      });
      void logActivity({
        userId: auth.id,
        action: "task.created",
        entityType: "Task",
        entityId: task.id,
        metadata: { title },
      });
      return jsonResponse({ task }, { status: 201 });
    } catch (err) {
      console.error("Unable to create task:", err);
      return jsonResponse({ error: "Unable to create task." }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleClearDoneTasks(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Not found." }, { status: 404 });
  }
  await clearDoneTasks(auth.id);
  return jsonResponse({ ok: true });
}

async function handleTaskById(
  request: Request,
  url: URL,
  id: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "PATCH" || request.method === "POST") {
    try {
      const body = await request.json();
      const patch: Parameters<typeof updateTask>[2] = {};
      if (typeof body.title === "string") {
        const title = body.title.trim();
        if (title.length > MAX_TASK_TITLE) {
          return badTaskPayload(
            `Title must be ${MAX_TASK_TITLE} characters or fewer.`,
          );
        }
        patch.title = title;
      }
      if (
        body.description !== null &&
        typeof body.description === "string" &&
        body.description.length > MAX_TASK_DESCRIPTION
      ) {
        return badTaskPayload(
          `Description must be ${MAX_TASK_DESCRIPTION} characters or fewer.`,
        );
      }
      if (
        body.dueDate !== undefined &&
        body.dueDate !== null &&
        typeof body.dueDate !== "number"
      ) {
        return badTaskPayload("A valid due date is required.");
      }
      if (
        body.status === "todo" ||
        body.status === "in_progress" ||
        body.status === "done"
      )
        patch.status = body.status;
      if (
        body.priority === "low" ||
        body.priority === "med" ||
        body.priority === "high"
      )
        patch.priority = body.priority;
      if (body.dueDate === null || typeof body.dueDate === "number")
        patch.dueDate = body.dueDate;
      if (body.category === null || typeof body.category === "string")
        patch.category = body.category;
      if (body.description === null || typeof body.description === "string")
        patch.description = body.description;
      if (body.projectId === null || typeof body.projectId === "string")
        patch.projectId = body.projectId;

      if (patch.projectId) {
        const projectError = await checkProjectRef(
          patch.projectId,
          auth.id,
          auth.role,
        );
        if (projectError) return projectError;
      }

      const task = await updateTask(auth.id, id, patch, auth.role);
      if (!task)
        return jsonResponse({ error: "Task not found." }, { status: 404 });
      void logActivity({
        userId: auth.id,
        action: "task.updated",
        entityType: "Task",
        entityId: id,
        metadata: patch,
      });
      return jsonResponse({ task });
    } catch (err) {
      console.error("Unable to update task:", err);
      return jsonResponse({ error: "Unable to update task." }, { status: 500 });
    }
  }

  if (request.method === "DELETE") {
    const removed = await deleteTask(auth.id, id, auth.role);
    if (!removed)
      return jsonResponse({ error: "Task not found." }, { status: 404 });
    void logActivity({
      userId: auth.id,
      action: "task.deleted",
      entityType: "Task",
      entityId: id,
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleTaskAssignees(
  request: Request,
  taskId: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const userIds = Array.isArray(body.userIds)
        ? body.userIds.filter((v: unknown) => typeof v === "string")
        : typeof body.userId === "string"
          ? [body.userId]
          : [];
      if (userIds.length === 0) {
        return jsonResponse(
          { error: "At least one userId is required." },
          { status: 400 },
        );
      }
      const task = await addAssignees(taskId, userIds, auth.id, auth.role);
      if (!task)
        return jsonResponse(
          {
            error: "Task not found or you don't have permission to assign it.",
          },
          { status: 404 },
        );
      void logActivity({
        userId: auth.id,
        action: "task.assignee_added",
        entityType: "Task",
        entityId: taskId,
        metadata: { userIds },
      });
      return jsonResponse({ task });
    } catch {
      return jsonResponse(
        { error: "Unable to add assignees." },
        { status: 500 },
      );
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleRemoveTaskAssignee(
  request: Request,
  taskId: string,
  userId: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }
  if (request.method !== "DELETE") {
    return jsonResponse({ error: "Not found." }, { status: 404 });
  }
  const task = await removeAssignee(taskId, userId, auth.id, auth.role);
  if (!task)
    return jsonResponse(
      { error: "Task not found or you don't have permission to edit it." },
      { status: 404 },
    );
  void logActivity({
    userId: auth.id,
    action: "task.assignee_removed",
    entityType: "Task",
    entityId: taskId,
    metadata: { userId },
  });
  return jsonResponse({ task });
}

async function handleTaskAssigneeCompletion(
  request: Request,
  taskId: string,
  userId: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }
  if (request.method !== "PATCH" && request.method !== "POST") {
    return jsonResponse({ error: "Not found." }, { status: 404 });
  }
  try {
    const body = await request.json();
    const completed = Boolean(body.completed);
    const task = await setAssigneeCompletion(
      taskId,
      userId,
      completed,
      auth.id,
      auth.role,
    );
    if (!task)
      return jsonResponse(
        { error: "Not found or you don't have permission to update this." },
        { status: 404 },
      );
    return jsonResponse({ task });
  } catch {
    return jsonResponse(
      { error: "Unable to update completion." },
      { status: 500 },
    );
  }
}

// Serialize a transformer row for the client: dates as epoch milliseconds
// (matching the shape the Transformers page expects), never raw Date objects.
function toTransformerDto(transformer: {
  id: string;
  serialNumber: string;
  name: string;
  location: string;
  district: string;
  ratingKva: number;
  status: string;
  lastInspectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    ...transformer,
    createdAt: transformer.createdAt.getTime(),
    updatedAt: transformer.updatedAt.getTime(),
    lastInspectedAt: transformer.lastInspectedAt?.getTime(),
  };
}

async function handleTransformers(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth)
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });

  if (request.method === "GET") {
    const transformers = await prisma.transformer.findMany({
      orderBy: { updatedAt: "desc" },
    });
    return jsonResponse({
      transformers: transformers.map((transformer) =>
        toTransformerDto(transformer),
      ),
    });
  }

  if (request.method === "POST") {
    if (auth.role !== "ADMIN" && auth.role !== "EDITOR") {
      return jsonResponse(
        { error: "Only admins and editors can add transformers." },
        { status: 403 },
      );
    }
    try {
      const body = await request.json();
      const serialNumber =
        typeof body.serialNumber === "string" ? body.serialNumber.trim() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const location =
        typeof body.location === "string" ? body.location.trim() : "";
      const district =
        typeof body.district === "string" ? body.district.trim() : "";
      const ratingKva = Number(body.ratingKva);
      if (
        !serialNumber ||
        !name ||
        !location ||
        !district ||
        !Number.isFinite(ratingKva) ||
        ratingKva <= 0
      ) {
        return jsonResponse(
          {
            error:
              "Serial number, name, location, district, and valid kVA rating are required.",
          },
          { status: 400 },
        );
      }
      const status =
        body.status === "maintenance" || body.status === "offline"
          ? body.status
          : "active";
      const transformer = await prisma.transformer.create({
        data: {
          serialNumber,
          name,
          location,
          district,
          ratingKva: Math.round(ratingKva),
          status,
        },
      });
      void logActivity({
        userId: auth.id,
        action: "transformer.created",
        entityType: "Transformer",
        entityId: transformer.id,
        metadata: { serialNumber, name },
      });
      return jsonResponse(
        { transformer: toTransformerDto(transformer) },
        {
          status: 201,
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes("Unique constraint")
      ) {
        return jsonResponse(
          { error: "That serial number already exists." },
          { status: 409 },
        );
      }
      return jsonResponse(
        { error: "Unable to add transformer." },
        { status: 500 },
      );
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleTransformerById(
  request: Request,
  id: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth)
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });

  if (request.method === "PATCH" || request.method === "POST") {
    if (auth.role !== "ADMIN" && auth.role !== "EDITOR") {
      return jsonResponse(
        { error: "Only admins and editors can edit transformers." },
        { status: 403 },
      );
    }
    try {
      const transformer = await prisma.transformer.findUnique({
        where: { id },
      });
      if (!transformer)
        return jsonResponse(
          { error: "Transformer not found." },
          { status: 404 },
        );

      const body = await request.json();
      const data: Record<string, unknown> = {};
      if (typeof body.name === "string") {
        const name = body.name.trim();
        if (!name || name.length > 120) {
          return jsonResponse(
            { error: "A valid asset name is required." },
            { status: 400 },
          );
        }
        data.name = name;
      }
      if (typeof body.location === "string") {
        const location = body.location.trim();
        if (!location) {
          return jsonResponse(
            { error: "A valid location is required." },
            { status: 400 },
          );
        }
        data.location = location;
      }
      if (typeof body.district === "string") {
        const district = body.district.trim();
        if (!district) {
          return jsonResponse(
            { error: "A valid district is required." },
            { status: 400 },
          );
        }
        data.district = district;
      }
      if (body.ratingKva !== undefined && body.ratingKva !== null) {
        const ratingKva = Number(body.ratingKva);
        if (!Number.isFinite(ratingKva) || ratingKva <= 0) {
          return jsonResponse(
            { error: "A valid kVA rating is required." },
            { status: 400 },
          );
        }
        data.ratingKva = Math.round(ratingKva);
      }
      if (
        body.status === "active" ||
        body.status === "maintenance" ||
        body.status === "offline"
      ) {
        data.status = body.status;
      }
      if (body.lastInspectedAt !== undefined && body.lastInspectedAt !== null) {
        if (
          typeof body.lastInspectedAt !== "number" ||
          !Number.isFinite(body.lastInspectedAt)
        ) {
          return jsonResponse(
            { error: "A valid inspection date is required." },
            { status: 400 },
          );
        }
        data.lastInspectedAt = new Date(body.lastInspectedAt);
      }

      const updated = await prisma.transformer.update({ where: { id }, data });
      void logActivity({
        userId: auth.id,
        action: "transformer.updated",
        entityType: "Transformer",
        entityId: updated.id,
        metadata: {
          serialNumber: updated.serialNumber,
          fields: Object.keys(data),
        },
      });
      return jsonResponse({ transformer: toTransformerDto(updated) });
    } catch (error) {
      console.error("Unable to update transformer:", error);
      return jsonResponse(
        { error: "Unable to update transformer." },
        { status: 500 },
      );
    }
  }

  if (request.method === "DELETE") {
    if (auth.role !== "ADMIN" && auth.role !== "EDITOR") {
      return jsonResponse(
        { error: "Only admins and editors can remove transformers." },
        { status: 403 },
      );
    }
    const existing = await prisma.transformer.findUnique({ where: { id } });
    if (!existing)
      return jsonResponse({ error: "Transformer not found." }, { status: 404 });
    await prisma.transformer.delete({ where: { id } });
    void logActivity({
      userId: auth.id,
      action: "transformer.deleted",
      entityType: "Transformer",
      entityId: id,
      metadata: { serialNumber: existing.serialNumber },
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleProjects(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "GET") {
    const projects = await listProjects();
    return jsonResponse({ projects });
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) {
        return jsonResponse(
          { error: "Project name is required." },
          { status: 400 },
        );
      }
      if (name.length > 120) {
        return jsonResponse(
          { error: "Project name is too long." },
          { status: 400 },
        );
      }
      const description =
        typeof body.description === "string"
          ? body.description.trim()
          : undefined;
      const project = await createProject(auth.id, { name, description });
      void logActivity({
        userId: auth.id,
        action: "project.created",
        entityType: "Project",
        entityId: project.id,
        metadata: { name },
      });
      return jsonResponse({ project }, { status: 201 });
    } catch {
      return jsonResponse(
        { error: "Unable to create project." },
        { status: 500 },
      );
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleProjectById(
  request: Request,
  id: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "GET") {
    const project = await getProject(id);
    if (!project)
      return jsonResponse({ error: "Project not found." }, { status: 404 });
    return jsonResponse({ project });
  }

  if (request.method === "PATCH" || request.method === "POST") {
    try {
      const body = await request.json();
      const patch: Parameters<typeof updateProject>[3] = {};
      if (typeof body.name === "string") {
        const name = body.name.trim();
        if (!name)
          return jsonResponse(
            { error: "Project name can't be empty." },
            { status: 400 },
          );
        patch.name = name;
      }
      if (body.description === null || typeof body.description === "string")
        patch.description = body.description;
      if (body.status === "active" || body.status === "archived")
        patch.status = body.status;

      const project = await updateProject(id, auth.id, auth.role, patch);
      if (!project)
        return jsonResponse(
          {
            error: "Project not found or you don't have permission to edit it.",
          },
          { status: 404 },
        );
      void logActivity({
        userId: auth.id,
        action: "project.updated",
        entityType: "Project",
        entityId: id,
        metadata: patch,
      });
      return jsonResponse({ project });
    } catch {
      return jsonResponse(
        { error: "Unable to update project." },
        { status: 500 },
      );
    }
  }

  if (request.method === "DELETE") {
    const removed = await deleteProject(id, auth.id, auth.role);
    if (!removed)
      return jsonResponse(
        {
          error: "Project not found or you don't have permission to delete it.",
        },
        { status: 404 },
      );
    void logActivity({
      userId: auth.id,
      action: "project.deleted",
      entityType: "Project",
      entityId: id,
    });
    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleProjectMembers(
  request: Request,
  projectId: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const userIds = Array.isArray(body.userIds)
        ? body.userIds.filter((v: unknown) => typeof v === "string")
        : typeof body.userId === "string"
          ? [body.userId]
          : [];
      if (userIds.length === 0) {
        return jsonResponse(
          { error: "At least one userId is required." },
          { status: 400 },
        );
      }
      const project = await addMembers(projectId, userIds, auth.id, auth.role);
      if (!project)
        return jsonResponse(
          {
            error:
              "Project not found or you don't have permission to add members.",
          },
          { status: 404 },
        );
      void logActivity({
        userId: auth.id,
        action: "project.member_added",
        entityType: "Project",
        entityId: projectId,
        metadata: { userIds },
      });
      return jsonResponse({ project });
    } catch {
      return jsonResponse({ error: "Unable to add members." }, { status: 500 });
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

async function handleRemoveProjectMember(
  request: Request,
  projectId: string,
  userId: string,
): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }
  if (request.method !== "DELETE") {
    return jsonResponse({ error: "Not found." }, { status: 404 });
  }
  const project = await removeMember(projectId, userId, auth.id, auth.role);
  if (!project)
    return jsonResponse(
      {
        error:
          "Project not found, member not found, or you don't have permission.",
      },
      { status: 404 },
    );
  void logActivity({
    userId: auth.id,
    action: "project.member_removed",
    entityType: "Project",
    entityId: projectId,
    metadata: { userId },
  });
  return jsonResponse({ project });
}

async function handleActivity(request: Request, url: URL): Promise<Response> {
  const auth = await requireUser(request);
  if (!auth) {
    return jsonResponse({ error: "Not authenticated." }, { status: 401 });
  }
  if (auth.role !== "ADMIN" && auth.role !== "EDITOR") {
    return jsonResponse({ error: "Access denied." }, { status: 403 });
  }
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam
    ? Math.min(Math.max(parseInt(limitParam, 10) || 100, 1), 500)
    : 100;
  const action = url.searchParams.get("action") ?? undefined;
  const userId = url.searchParams.get("userId") ?? undefined;
  const entries = await listActivity({ limit, action, userId });
  return jsonResponse({ entries });
}

async function handleApiRequest(request: Request, url: URL): Promise<Response> {
  if (url.pathname === "/api/auth/login" && request.method === "POST") {
    return handleAuthLogin(request);
  }
  if (url.pathname === "/api/auth/register" && request.method === "POST") {
    return handleAuthRegister(request);
  }
  if (url.pathname === "/api/auth/logout" && request.method === "POST") {
    return handleAuthLogout(request);
  }
  if (url.pathname === "/api/auth/refresh" && request.method === "POST") {
    return handleAuthRefresh(request);
  }
  if (url.pathname === "/api/auth/session" && request.method === "GET") {
    return handleAuthSession(request);
  }
  if (url.pathname === "/api/reset" && request.method === "POST") {
    return handleReset(request);
  }
  if (url.pathname === "/api/users" && request.method === "GET") {
    return handleAdminUsers(request, url);
  }
  if (url.pathname.startsWith("/api/users/") && request.method === "POST") {
    return handleAdminUsers(request, url);
  }
  if (
    url.pathname === "/api/projects" &&
    (request.method === "GET" || request.method === "POST")
  ) {
    return handleProjects(request);
  }
  if (
    url.pathname === "/api/transformers" &&
    (request.method === "GET" || request.method === "POST")
  ) {
    return handleTransformers(request);
  }
  if (url.pathname.startsWith("/api/transformers/")) {
    const rest = url.pathname
      .slice("/api/transformers/".length)
      .split("/")
      .filter(Boolean);
    if (
      rest.length === 1 &&
      ["PATCH", "POST", "DELETE"].includes(request.method)
    ) {
      return handleTransformerById(request, rest[0]);
    }
  }
  if (url.pathname === "/api/activity" && request.method === "GET") {
    return handleActivity(request, url);
  }
  if (url.pathname.startsWith("/api/projects/")) {
    const rest = url.pathname
      .slice("/api/projects/".length)
      .split("/")
      .filter(Boolean);
    // /api/projects/:id/members/:userId
    if (rest.length === 3 && rest[1] === "members") {
      return handleRemoveProjectMember(request, rest[0], rest[2]);
    }
    // /api/projects/:id/members
    if (rest.length === 2 && rest[1] === "members") {
      return handleProjectMembers(request, rest[0]);
    }
    // /api/projects/:id
    if (
      rest.length === 1 &&
      ["GET", "PATCH", "POST", "DELETE"].includes(request.method)
    ) {
      return handleProjectById(request, rest[0]);
    }
  }
  if (
    url.pathname === "/api/tasks" &&
    (request.method === "GET" || request.method === "POST")
  ) {
    return handleTasks(request, url);
  }
  if (url.pathname === "/api/tasks/clear-done" && request.method === "POST") {
    return handleClearDoneTasks(request);
  }
  if (url.pathname.startsWith("/api/tasks/")) {
    const rest = url.pathname
      .slice("/api/tasks/".length)
      .split("/")
      .filter(Boolean);
    // /api/tasks/:id/assignees/:userId/completion
    if (
      rest.length === 4 &&
      rest[1] === "assignees" &&
      rest[3] === "completion"
    ) {
      return handleTaskAssigneeCompletion(request, rest[0], rest[2]);
    }
    // /api/tasks/:id/assignees/:userId
    if (rest.length === 3 && rest[1] === "assignees") {
      return handleRemoveTaskAssignee(request, rest[0], rest[2]);
    }
    // /api/tasks/:id/assignees
    if (rest.length === 2 && rest[1] === "assignees") {
      return handleTaskAssignees(request, rest[0]);
    }
    // /api/tasks/:id
    if (
      rest.length === 1 &&
      ["PATCH", "POST", "DELETE"].includes(request.method)
    ) {
      return handleTaskById(request, url, rest[0]);
    }
  }

  return jsonResponse({ error: "Not found." }, { status: 404 });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
export async function normalizeCatastrophicSsrResponse(
  response: Response,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(
    consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`),
  );
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as {
      unhandled?: unknown;
      message?: unknown;
    };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) {
        const apiResponse = await handleApiRequest(request, url);
        return withSecurityHeaders(apiResponse);
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(
        await normalizeCatastrophicSsrResponse(response),
      );
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
