import { prisma } from "./prisma";

export type ActivityAction =
  | "user.login"
  | "user.registered"
  | "user.role_changed"
  | "task.created"
  | "task.updated"
  | "task.deleted"
  | "task.completion_toggled"
  | "task.assignee_added"
  | "task.assignee_removed"
  | "project.created"
  | "project.updated"
  | "project.deleted"
  | "project.member_added"
  | "project.member_removed"
  | "transformer.created"
  | "transformer.updated"
  | "transformer.deleted";

export type ActivityLogDto = {
  id: string;
  userId?: string;
  userName?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
};

// Logging is best-effort: a failure here should never break the request
// that triggered it, so every call site should treat this as fire-and-forget.
export async function logActivity(input: {
  userId?: string | null;
  action: ActivityAction;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: input.userId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: input.metadata ? JSON.stringify(input.metadata) : undefined,
      },
    });
  } catch (err) {
    console.error("Failed to write activity log:", err);
  }
}

export async function listActivity(opts?: {
  limit?: number;
  action?: string;
  userId?: string;
}): Promise<ActivityLogDto[]> {
  const limit = Math.min(opts?.limit ?? 100, 500);
  const rows = await prisma.activityLog.findMany({
    where: {
      ...(opts?.action ? { action: opts.action } : {}),
      ...(opts?.userId ? { userId: opts.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { user: { select: { name: true } } },
  });

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId ?? undefined,
    userName: row.user?.name,
    action: row.action,
    entityType: row.entityType ?? undefined,
    entityId: row.entityId ?? undefined,
    metadata: row.metadata ? safeJsonParse(row.metadata) : undefined,
    createdAt: row.createdAt.getTime(),
  }));
}

function safeJsonParse(raw: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
