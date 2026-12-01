import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { resetTables, setupTestDb, type TestDb } from "./test-db";

let db: TestDb;
let tasksStore: typeof import("../tasks-store");
let usersStore: typeof import("../users-store");

beforeAll(async () => {
  db = await setupTestDb();
  tasksStore = await import("../tasks-store");
  usersStore = await import("../users-store");
});

afterAll(async () => {
  await db.cleanup();
});

beforeEach(async () => {
  await resetTables(db.prisma);
});

async function makeUser(
  name: string,
  role: "ADMIN" | "EDITOR" | "USER" = "USER",
) {
  const user = await usersStore.createUser(
    name,
    `${name}@test.com`,
    "password123",
    role,
  );
  if (!user) throw new Error(`Could not create ${name}`);
  return user;
}

describe("tasks-store", () => {
  it("defaults assignees to the creator", async () => {
    const ada = await makeUser("Ada");
    const task = await tasksStore.createTask(ada.id, {
      title: "Fix feeder",
      priority: "high",
    });
    expect(task.assignees).toHaveLength(1);
    expect(task.assignees[0].userId).toBe(ada.id);
    expect(task.userId).toBe(ada.id);
    expect(task.completionRate).toBe(0);
  });

  it("marks assignees completed when a task is created as done", async () => {
    const ada = await makeUser("Ada");
    const task = await tasksStore.createTask(ada.id, {
      title: "Done task",
      priority: "low",
      status: "done",
    });
    expect(task.status).toBe("done");
    expect(task.completionRate).toBe(1);
    expect(task.assignees[0].completed).toBe(true);
    expect(task.assignees[0].completedAt).toBeTruthy();
  });

  it("syncs assignee completion when status is patched", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");
    const task = await tasksStore.createTask(ada.id, {
      title: "Shared task",
      priority: "med",
      assigneeIds: [ada.id, bob.id],
    });
    expect(task.completionRate).toBe(0);

    const done = await tasksStore.updateTask(
      ada.id,
      task.id,
      { status: "done" },
      "USER",
    );
    expect(done?.status).toBe("done");
    expect(done?.completionRate).toBe(1);
    expect(done?.assignees.every((a) => a.completed)).toBe(true);

    const reopened = await tasksStore.updateTask(
      ada.id,
      task.id,
      { status: "todo" },
      "USER",
    );
    expect(reopened?.completionRate).toBe(0);
    expect(reopened?.assignees.every((a) => !a.completed)).toBe(true);
  });

  it("only allows owners, assignees, or ADMIN/EDITOR to update a task", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");
    const outsider = await makeUser("Cleo");
    const task = await tasksStore.createTask(ada.id, {
      title: "Ada's task",
      priority: "med",
    });

    // Another user with no relation to the task cannot update it.
    expect(
      await tasksStore.updateTask(outsider.id, task.id, { title: "x" }),
    ).toBeNull();
    // A different assignee can (they're on the task).
    const added = await tasksStore.addAssignees(
      task.id,
      [bob.id],
      ada.id,
      "USER",
    );
    expect(added).not.toBeNull();
    expect(
      await tasksStore.updateTask(bob.id, task.id, { title: "edited" }),
    ).not.toBeNull();
  });

  it("owner or ADMIN/EDITOR can delete; others cannot", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");
    const task = await tasksStore.createTask(ada.id, {
      title: "t",
      priority: "med",
    });
    expect(await tasksStore.deleteTask(bob.id, task.id)).toBe(false);
    expect(await tasksStore.deleteTask(ada.id, task.id)).toBe(true);
    expect(await tasksStore.deleteTask(ada.id, task.id)).toBe(false);
  });

  it("setAssigneeCompletion lets a person toggle their own portion and syncs status", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");
    const task = await tasksStore.createTask(ada.id, {
      title: "Shared task",
      priority: "med",
      assigneeIds: [ada.id, bob.id],
    });

    // Bob marks himself done; the overall status is not done yet.
    const bobDone = await tasksStore.setAssigneeCompletion(
      task.id,
      bob.id,
      true,
      bob.id,
    );
    expect(bobDone?.completionRate).toBe(0.5);
    expect(bobDone?.status).toBe("todo");

    // Ada marks herself done too → whole task flips to done.
    const adaDone = await tasksStore.setAssigneeCompletion(
      task.id,
      ada.id,
      true,
      ada.id,
    );
    expect(adaDone?.completionRate).toBe(1);
    expect(adaDone?.status).toBe("done");

    // Bob un-completes his portion → status drops back.
    const bobBack = await tasksStore.setAssigneeCompletion(
      task.id,
      bob.id,
      false,
      bob.id,
    );
    expect(bobBack?.completionRate).toBe(0.5);
    expect(bobBack?.status).toBe("in_progress");
  });

  it("setAssigneeCompletion rejects strangers toggling other people's completion", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");
    const stranger = await makeUser("Cleo");
    const task = await tasksStore.createTask(ada.id, {
      title: "t",
      priority: "med",
      assigneeIds: [bob.id],
    });
    expect(
      await tasksStore.setAssigneeCompletion(
        task.id,
        bob.id,
        true,
        stranger.id,
      ),
    ).toBeNull();
  });

  it("clearDoneTasks removes only the caller's own completed tasks", async () => {
    const ada = await makeUser("Ada");
    const bob = await makeUser("Bob");

    const adaTask = await tasksStore.createTask(ada.id, {
      title: "Ada done",
      priority: "med",
    });
    await tasksStore.updateTask(ada.id, adaTask.id, { status: "done" }, "USER");

    // Bob's task is complete for Bob but owned by Bob — Ada's clear must not touch it.
    const bobTask = await tasksStore.createTask(bob.id, {
      title: "Bob done",
      priority: "med",
    });
    await tasksStore.updateTask(bob.id, bobTask.id, { status: "done" }, "USER");

    await tasksStore.clearDoneTasks(ada.id);

    const adaTasks = await tasksStore.listTasksForUser(ada.id);
    const bobTasks = await tasksStore.listTasksForUser(bob.id);
    expect(adaTasks.map((t) => t.id)).not.toContain(adaTask.id);
    expect(bobTasks.map((t) => t.id)).toContain(bobTask.id);
  });

  it("listTasksForUser scopes by project", async () => {
    const ada = await makeUser("Ada");
    const project = await db.prisma.project.create({
      data: {
        name: "P1",
        ownerId: ada.id,
        members: { create: { userId: ada.id, roleInProject: "owner" } },
      },
    });
    const inProject = await tasksStore.createTask(ada.id, {
      title: "in",
      priority: "med",
      projectId: project.id,
    });
    const outside = await tasksStore.createTask(ada.id, {
      title: "out",
      priority: "med",
    });

    const scoped = await tasksStore.listTasksForUser(ada.id, {
      projectId: project.id,
    });
    expect(scoped.map((t) => t.id)).toEqual([inProject.id]);
    expect(scoped.map((t) => t.id)).not.toContain(outside.id);
  });
});
