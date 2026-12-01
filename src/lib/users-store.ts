import bcrypt from "bcrypt";
import type { PublicUser, UserRole } from "./types";
import { prisma } from "./prisma";

const SALT_ROUNDS = 10;

type DbUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordHash: string;
};

function getPublicUser(user: DbUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role as UserRole,
  };
}

export async function findUserByEmail(email: string): Promise<DbUser | null> {
  return prisma.user.findUnique({ where: { email: email.toLowerCase() } });
}

export async function verifyUserPassword(
  user: DbUser,
  password: string,
): Promise<boolean> {
  return bcrypt.compare(password, user.passwordHash);
}

export async function createUser(
  name: string,
  email: string,
  password: string,
  role: UserRole = "USER",
): Promise<PublicUser | null> {
  const normalized = email.trim().toLowerCase();
  const existing = await findUserByEmail(normalized);
  if (existing) return null;

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const user = await prisma.user.create({
    data: {
      email: normalized,
      name: name.trim() || "New User",
      passwordHash,
      role,
    },
  });
  return getPublicUser(user);
}

export async function findUserById(id: string): Promise<DbUser | null> {
  return prisma.user.findUnique({ where: { id } });
}

export async function findUsersByIds(ids: string[]): Promise<DbUser[]> {
  return prisma.user.findMany({ where: { id: { in: ids } } });
}

export async function countAdmins(): Promise<number> {
  return prisma.user.count({ where: { role: "ADMIN" } });
}

export async function getAllUsers(): Promise<PublicUser[]> {
  const users = await prisma.user.findMany({ orderBy: { createdAt: "asc" } });
  return users.map(getPublicUser);
}

export async function updateUserRole(
  id: string,
  role: UserRole,
): Promise<PublicUser | null> {
  try {
    const user = await prisma.user.update({ where: { id }, data: { role } });
    return getPublicUser(user);
  } catch {
    return null; // user not found
  }
}

export async function getPublicUserById(
  id: string,
): Promise<PublicUser | null> {
  const user = await prisma.user.findUnique({ where: { id } });
  return user ? getPublicUser(user) : null;
}
