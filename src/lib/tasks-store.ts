import { prisma } from "./prisma";

export type Priority = "low" | "med" | "high";
export type TaskStatus = "todo" | "in_progress" | "done";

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
  assignee?: { id: string; name: string; email: string };
};

type DbTask = {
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
};

type DbTaskWithUser = DbTask & {
  user: {
    id: string;
    name: string;
    email: string;
  };
};

function toDto(task: DbTaskWithUser): TaskDto {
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
    assignee: {
      id: task.user.id,
      name: task.user.name,
      email: task.user.email,
    },
  };
}

export async function listTasksForUser(userId: string, opts?: { projectId?: string }): Promise<TaskDto[]> {
  const tasks = await prisma.task.findMany({
    where: { userId, ...(opts?.projectId ? { projectId: opts.projectId } : {}) },
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return tasks.map(toDto);
}

export async function listAllTasks(opts?: { projectId?: string }): Promise<TaskDto[]> {
  const tasks = await prisma.task.findMany({
    where: opts?.projectId ? { projectId: opts.projectId } : undefined,
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  return tasks.map(toDto);
}

export async function createTask(
  userId: string,
  input: {
    title: string;
    status?: TaskStatus;
    priority: Priority;
    dueDate?: number;
    category?: string;
    description?: string;
    projectId?: string | null;
  },
): Promise<TaskDto> {
  const task = await prisma.task.create({
    data: {
      userId,
      title: input.title,
      status: input.status ?? "todo",
      priority: input.priority,
      dueDate: input.dueDate ? new Date(input.dueDate) : null,
      category: input.category,
      description: input.description,
      projectId: input.projectId ?? null,
    },
    include: { user: { select: { id: true, name: true, email: true } } },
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
    userId: string | null;
    projectId: string | null;
  }>,
  requesterRole?: string,
): Promise<TaskDto | null> {
  const existing = await prisma.task.findUnique({ where: { id } });
  if (!existing) return null;
  if (existing.userId !== userId && requesterRole !== "ADMIN" && requesterRole !== "EDITOR") return null;

  const data: any = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate ? new Date(patch.dueDate) : null } : {}),
    ...(patch.category !== undefined ? { category: patch.category } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.projectId !== undefined ? { projectId: patch.projectId } : {}),
  };

  // Allow reassignment of task owner when requester has elevated role
  if (patch.userId !== undefined && (requesterRole === "ADMIN" || requesterRole === "EDITOR")) {
    data.userId = patch.userId;
  }

  const task = await prisma.task.update({
    where: { id },
    data,
    include: { user: { select: { id: true, name: true, email: true } } },
  });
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
  await prisma.task.deleteMany({ where: { userId, status: "done" } });
}
