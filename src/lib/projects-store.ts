import { prisma } from "./prisma";

export type ProjectStatus = "active" | "archived";

export type ProjectDto = {
  id: string;
  name: string;
  description?: string;
  status: ProjectStatus;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  taskCount?: number;
};

type DbProject = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  _count?: { tasks: number };
};

function toDto(project: DbProject): ProjectDto {
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? undefined,
    status: project.status as ProjectStatus,
    ownerId: project.ownerId,
    createdAt: project.createdAt.getTime(),
    updatedAt: project.updatedAt.getTime(),
    taskCount: project._count?.tasks,
  };
}

// Every authenticated user can see all projects (mirrors how the rest of
// the app works today — there's no per-project membership model yet).
export async function listProjects(): Promise<ProjectDto[]> {
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { tasks: true } } },
  });
  return projects.map(toDto);
}

export async function getProject(id: string): Promise<ProjectDto | null> {
  const project = await prisma.project.findUnique({
    where: { id },
    include: { _count: { select: { tasks: true } } },
  });
  return project ? toDto(project) : null;
}

export async function createProject(
  ownerId: string,
  input: { name: string; description?: string },
): Promise<ProjectDto> {
  const project = await prisma.project.create({
    data: { name: input.name, description: input.description, ownerId },
    include: { _count: { select: { tasks: true } } },
  });
  return toDto(project);
}

// Only the project's owner, or an ADMIN/EDITOR, may update or delete it.
export function canManageProject(
  project: { ownerId: string },
  requesterId: string,
  requesterRole: string,
): boolean {
  return project.ownerId === requesterId || requesterRole === "ADMIN" || requesterRole === "EDITOR";
}

export async function updateProject(
  id: string,
  requesterId: string,
  requesterRole: string,
  patch: Partial<{ name: string; description: string | null; status: ProjectStatus }>,
): Promise<ProjectDto | null> {
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return null;
  if (!canManageProject(existing, requesterId, requesterRole)) return null;

  const project = await prisma.project.update({
    where: { id },
    data: patch,
    include: { _count: { select: { tasks: true } } },
  });
  return toDto(project);
}

export async function deleteProject(id: string, requesterId: string, requesterRole: string): Promise<boolean> {
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return false;
  if (!canManageProject(existing, requesterId, requesterRole)) return false;

  await prisma.project.delete({ where: { id } });
  return true;
}
