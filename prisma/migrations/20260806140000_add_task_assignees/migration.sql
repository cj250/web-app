-- AlterTable: track who assigned/created each task
ALTER TABLE "Task" ADD COLUMN "assignedById" TEXT REFERENCES "User"("id") ON DELETE SET NULL;

-- CreateIndex
CREATE INDEX "Task_assignedById_idx" ON "Task"("assignedById");

-- CreateTable: multi-person assignment, each with independent completion
CREATE TABLE "TaskAssignee" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskAssignee_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TaskAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_key" ON "TaskAssignee"("taskId", "userId");

-- CreateIndex
CREATE INDEX "TaskAssignee_userId_idx" ON "TaskAssignee"("userId");

-- Backfill: every existing task's current owner becomes its first assignee,
-- with completion derived from the task's existing status.
INSERT INTO "TaskAssignee" ("id", "taskId", "userId", "completed", "completedAt", "createdAt")
SELECT lower(hex(randomblob(16))), "id", "userId", CASE WHEN "status" = 'done' THEN 1 ELSE 0 END,
       CASE WHEN "status" = 'done' THEN "updatedAt" ELSE NULL END, "createdAt"
FROM "Task";
