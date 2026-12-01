import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Test database bootstrap shared by the DB-backed suites. Each test file
// gets a fresh temp SQLite file with the real migrations applied, and the
// Prisma singleton in this worker pointed at it.
//
// IMPORTANT: test files must import the server/store modules dynamically
// AFTER calling setupTestDb(), so prisma.ts evaluates with DATABASE_URL set
// to the temp database and not whatever the developer's .env contains.
// Requires the Prisma client to be generated first (npm run postinstall or
// `npx prisma generate`).

const PROJECT_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export type PrismaClientType = NonNullable<
  Awaited<ReturnType<typeof getPrismaClient>>
>;

async function getPrismaClient(): Promise<PrismaClientType> {
  const mod = await import("../prisma");
  return mod.prisma;
}

export type TestDb = {
  prisma: PrismaClientType;
  dbUrl: string;
  cleanup: () => Promise<void>;
};

export async function setupTestDb(): Promise<TestDb> {
  const dir = mkdtempSync(path.join(tmpdir(), "uedcl-test-"));
  const dbPath = path.join(dir, "test.db");
  const dbUrl = `file:${dbPath}`;
  process.env.DATABASE_URL = dbUrl;

  // Apply the real migrations to the temp database.
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: "pipe",
  });

  // Clear any prisma singleton a previous test file in this worker left
  // behind, then create a client bound to the temp database.
  (globalThis as { __prisma?: unknown }).__prisma = undefined;
  const prisma = await getPrismaClient();

  return {
    prisma,
    dbUrl,
    cleanup: async () => {
      await prisma.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Delete every row so tests within a file stay independent.
export async function resetTables(prisma: PrismaClientType): Promise<void> {
  await prisma.taskAssignee.deleteMany();
  await prisma.task.deleteMany();
  await prisma.refreshToken.deleteMany();
  await prisma.projectMember.deleteMany();
  await prisma.project.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.transformer.deleteMany();
  await prisma.user.deleteMany();
}
