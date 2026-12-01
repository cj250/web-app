import { prisma } from "./prisma";

export type ProjectStatus = "active" | "archived";

export type MemberDto = {
  userId: string;
  name: string;
  email: string;
  roleInProject: string;
};

export type ProjectDto = {
  id: string;
  name: string;
  description?: string;
  status: ProjectStatus;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  taskCount?: number;
  memberCount?: number;
  members?: MemberDto[];
};

type DbProject = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  _count?: { tasks: number; members: number };
  members?: {
    userId: string;
    roleInProject: string;
    user: { name: string; email: string };
  }[];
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
    memberCount: project._count?.members,
    members: project.members?.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      roleInProject: m.roleInProject,
    })),
  };
}

const listInclude = { _count: { select: { tasks: true, members: true } } };
const detailInclude = {
  _count: { select: { tasks: true, members: true } },
  members: {
    include: { user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" as const },
  },
};

// Every authenticated user can see all projects (mirrors how the rest of
// the app works today). ProjectMember tracks who's actually on the team,
// shown on the project detail page and manageable by the owner/ADMIN/EDITOR.
export async function listProjects(): Promise<ProjectDto[]> {
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: "desc" },
    include: listInclude,
  });
  return projects.map(toDto);
}

export async function getProject(id: string): Promise<ProjectDto | null> {
  const project = await prisma.project.findUnique({
    where: { id },
    include: detailInclude,
  });
  return project ? toDto(project) : null;
}

export async function createProject(
  ownerId: string,
  input: { name: string; description?: string },
): Promise<ProjectDto> {
  const project = await prisma.project.create({
    data: {
      name: input.name,
      description: input.description,
      ownerId,
      members: { create: { userId: ownerId, roleInProject: "owner" } },
    },
    include: listInclude,
  });
  return toDto(project);
}

// Only the project's owner, or an ADMIN/EDITOR, may update or delete it.
export function canManageProject(
  project: { ownerId: string },
  requesterId: string,
  requesterRole: string,
): boolean {
  return (
    project.ownerId === requesterId ||
    requesterRole === "ADMIN" ||
    requesterRole === "EDITOR"
  );
}

export async function updateProject(
  id: string,
  requesterId: string,
  requesterRole: string,
  patch: Partial<{
    name: string;
    description: string | null;
    status: ProjectStatus;
  }>,
): Promise<ProjectDto | null> {
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return null;
  if (!canManageProject(existing, requesterId, requesterRole)) return null;

  const project = await prisma.project.update({
    where: { id },
    data: patch,
    include: listInclude,
  });
  return toDto(project);
}

export async function deleteProject(
  id: string,
  requesterId: string,
  requesterRole: string,
): Promise<boolean> {
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return false;
  if (!canManageProject(existing, requesterId, requesterRole)) return false;

  await prisma.project.delete({ where: { id } });
  return true;
}

// --- Team membership -------------------------------------------------------

// True when the user belongs to the project (owners are members too).
export async function isProjectMember(
  projectId: string,
  userId: string,
): Promise<boolean> {
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
  });
  return membership !== null;
}

export async function addMembers(
  projectId: string,
  userIds: string[],
  requesterId: string,
  requesterRole: string,
): Promise<ProjectDto | null> {
  const existing = await prisma.project.findUnique({
    where: { id: projectId },
  });
  if (!existing) return null;
  if (!canManageProject(existing, requesterId, requesterRole)) return null;

  await prisma.projectMember.createMany({
    data: userIds.map((userId) => ({ projectId, userId })),
    skipDuplicates: true,
  });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: detailInclude,
  });
  return project ? toDto(project) : null;
}

export async function removeMember(
  projectId: string,
  userId: string,
  requesterId: string,
  requesterRole: string,
): Promise<ProjectDto | null> {
  const existing = await prisma.project.findUnique({
    where: { id: projectId },
  });
  if (!existing) return null;
  if (!canManageProject(existing, requesterId, requesterRole)) return null;
  if (userId === existing.ownerId) return null; // can't remove the owner

  await prisma.projectMember.deleteMany({ where: { projectId, userId } });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: detailInclude,
  });
  return project ? toDto(project) : null;
}
