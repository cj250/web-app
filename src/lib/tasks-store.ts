import { prisma } from "./prisma";

export type Priority = "low" | "med" | "high";
export type TaskStatus = "todo" | "in_progress" | "done";

export type AssigneeDto = {
  userId: string;
  name: string;
  email: string;
  completed: boolean;
  completedAt?: number;
};

export type TaskDto = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  createdAt: number;
  dueDate?: number;
  category?: string;
  description?: string;
  userId: string;
  projectId?: string;
  assignedBy?: { id: string; name: string; email: string };
  assignees: AssigneeDto[];
  completionRate: number; // 0..1, fraction of assignees marked completed
};

type DbTaskFull = {
  id: string;
  title: string;
  status: string;
  priority: string;
  category: string | null;
  description: string | null;
  dueDate: Date | null;
  createdAt: Date;
  userId: string;
  projectId: string | null;
  assignedById: string | null;
  assignedBy: { id: string; name: string; email: string } | null;
  assignees: {
    userId: string;
    completed: boolean;
    completedAt: Date | null;
    user: { id: string; name: string; email: string };
  }[];
};

const taskInclude = {
  assignedBy: { select: { id: true, name: true, email: true } },
  assignees: {
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" as const },
  },
};

function toDto(task: DbTaskFull): TaskDto {
  const assignees: AssigneeDto[] = task.assignees.map((a) => ({
    userId: a.userId,
    name: a.user.name,
    email: a.user.email,
    completed: a.completed,
    completedAt: a.completedAt ? a.completedAt.getTime() : undefined,
  }));
  const completionRate = assignees.length > 0 ? assignees.filter((a) => a.completed).length / assignees.length : 0;

  return {
    id: task.id,
    title: task.title,
    status: task.status as TaskStatus,
    priority: task.priority as Priority,
    createdAt: task.createdAt.getTime(),
    dueDate: task.dueDate ? task.dueDate.getTime() : undefined,
    category: task.category ?? undefined,
    description: task.description ?? undefined,
    userId: task.userId,
    projectId: task.projectId ?? undefined,
    assignedBy: task.assignedBy ?? undefined,
    assignees,
    completionRate,
  };
}

export async function listTasksForUser(userId: string, opts?: { projectId?: string }): Promise<TaskDto[]> {
  const tasks = await prisma.task.findMany({
    where: {
      assignees: { some: { userId } },
      ...(opts?.projectId ? { projectId: opts.projectId } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: taskInclude,
  });
  return tasks.map(toDto);
}

export async function listAllTasks(opts?: { projectId?: string }): Promise<TaskDto[]> {
  const tasks = await prisma.task.findMany({
    where: opts?.projectId ? { projectId: opts.projectId } : undefined,
    orderBy: { createdAt: "desc" },
    include: taskInclude,
  });
  return tasks.map(toDto);
}

export async function createTask(
  requesterId: string,
  input: {
    title: string;
    status?: TaskStatus;
    priority: Priority;
    dueDate?: number;
    category?: string;
    description?: string;
    projectId?: string | null;
    assigneeIds?: string[]; // if omitted/empty, defaults to [requesterId]
  },
): Promise<TaskDto> {
  const assigneeIds = input.assigneeIds && input.assigneeIds.length > 0 ? [...new Set(input.assigneeIds)] : [requesterId];
  const primaryOwnerId = assigneeIds[0];

  const task = await prisma.task.create({
    data: {
      userId: primaryOwnerId,
      assignedById: requesterId,
      title: input.title,
      status: input.status ?? "todo",
      priority: input.priority,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      category: input.category,
      description: input.description,
      projectId: input.projectId ?? null,
      assignees: {
        create: assigneeIds.map((userId) => ({ userId, completed: (input.status ?? "todo") === "done" })),
      },
    },
    include: taskInclude,
  });
  return toDto(task);
}

export async function updateTask(
  userId: string,
  id: string,
  patch: Partial<{
    title: string;
    status: TaskStatus;
    priority: Priority;
    dueDate: number | null;
    category: string | null;
    description: string | null;
    projectId: string | null;
  }>,
  requesterRole?: string,
): Promise<TaskDto | null> {
  const existing = await prisma.task.findUnique({ where: { id }, include: { assignees: true } });
  if (!existing) return null;
  const isAssignee = existing.assignees.some((a) => a.userId === userId);
  if (!isAssignee && existing.userId !== userId && requesterRole !== "ADMIN" && requesterRole !== "EDITOR") return null;

  const data: any = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate ? new Date(patch.dueDate) : null } : {}),
    ...(patch.category !== undefined ? { category: patch.category } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
  };

  const task = await prisma.task.update({ where: { id }, data, include: taskInclude });
  return toDto(task);
}

export async function deleteTask(userId: string, id: string, requesterRole?: string): Promise<boolean> {
  const existing = await prisma.task.findUnique({ where: { id } });
  if (!existing) return false;
  if (existing.userId !== userId && requesterRole !== "ADMIN" && requesterRole !== "EDITOR") return false;
  await prisma.task.delete({ where: { id } });
  return true;
}

export async function clearDoneTasks(userId: string): Promise<void> {
  // A task is "done" for this user once their own assignment is marked completed.
  const rows = await prisma.taskAssignee.findMany({ where: { userId, completed: true }, select: { taskId: true } });
  const taskIds = rows.map((r) => r.taskId);
  if (taskIds.length === 0) return;
  await prisma.task.deleteMany({ where: { id: { in: taskIds }, userId } });
}

// --- Multi-assignee management -------------------------------------------

function canManageAssignees(requesterId: string, requesterRole: string | undefined, taskOwnerId: string): boolean {
  return requesterId === taskOwnerId || requesterRole === "ADMIN" || requesterRole === "EDITOR";
}

export async function addAssignees(
  taskId: string,
  userIds: string[],
  requesterId: string,
  requesterRole?: string,
): Promise<TaskDto | null> {
  const existing = await prisma.task.findUnique({ where: { id: taskId } });
  if (!existing) return null;
  if (!canManageAssignees(requesterId, requesterRole, existing.userId)) return null;

  await prisma.taskAssignee.createMany({
    data: userIds.map((userId) => ({ taskId, userId })),
    skipDuplicates: true,
  });

  const task = await prisma.task.findUnique({ where: { id: taskId }, include: taskInclude });
  return task ? toDto(task) : null;
}

export async function removeAssignee(
  taskId: string,
  userId: string,
  requesterId: string,
  requesterRole?: string,
): Promise<TaskDto | null> {
  const existing = await prisma.task.findUnique({ where: { id: taskId } });
  if (!existing) return null;
  if (!canManageAssignees(requesterId, requesterRole, existing.userId)) return null;

  await prisma.taskAssignee.deleteMany({ where: { taskId, userId } });

  const task = await prisma.task.findUnique({ where: { id: taskId }, include: taskInclude });
  return task ? toDto(task) : null;
}

// Lets a person mark their own portion of a (possibly shared) task done,
// independent of anyone else assigned to the same task.
export async function setAssigneeCompletion(
  taskId: string,
  targetUserId: string,
  completed: boolean,
  requesterId: string,
  requesterRole?: string,
): Promise<TaskDto | null> {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) return null;

  // A person can toggle their own completion; ADMIN/EDITOR/owner can toggle anyone's.
  const allowed =
    requesterId === targetUserId || requesterId === task.userId || requesterRole === "ADMIN" || requesterRole === "EDITOR";
  if (!allowed) return null;

  const assignment = await prisma.taskAssignee.findUnique({
    where: { taskId_userId: { taskId, userId: targetUserId } },
  });
  if (!assignment) return null;

  await prisma.taskAssignee.update({
    where: { taskId_userId: { taskId, userId: targetUserId } },
    data: { completed, completedAt: completed ? new Date() : null },
  });

  const updated = await prisma.task.findUnique({ where: { id: taskId }, include: taskInclude });
  if (!updated) return null;

  // If every assignee is now complete, reflect that on the overall task
  // status too (and vice versa) so the simple single-assignee UI still
  // behaves the way it always has.
  const allComplete = updated.assignees.length > 0 && updated.assignees.every((a) => a.completed);
  if (allComplete && updated.status !== "done") {
    await prisma.task.update({ where: { id: taskId }, data: { status: "done" } });
  } else if (!allComplete && updated.status === "done") {
    await prisma.task.update({ where: { id: taskId }, data: { status: "in_progress" } });
  }

  const final = await prisma.task.findUnique({ where: { id: taskId }, include: taskInclude });
  return final ? toDto(final) : null;
}
