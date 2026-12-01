import { describe, it, expect } from "vitest";
import {
  validateTitle,
  isOverdue,
  completionPercent,
  MAX_TITLE,
  type Task,
} from "../use-tasks";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    title: "Test task",
    status: "todo",
    priority: "med",
    createdAt: Date.now(),
    assignees: [],
    completionRate: 0,
    ...overrides,
  };
}

describe("validateTitle", () => {
  it("accepts a normal title", () => {
    const result = validateTitle("Write the SRS document");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe("Write the SRS document");
  });

  it("rejects an empty or whitespace-only title", () => {
    expect(validateTitle("").ok).toBe(false);
    expect(validateTitle("   ").ok).toBe(false);
  });

  it("collapses internal whitespace", () => {
    const result = validateTitle("too   many    spaces");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe("too many spaces");
  });

  it("rejects titles over the max length", () => {
    const result = validateTitle("a".repeat(MAX_TITLE + 1));
    expect(result.ok).toBe(false);
  });
});

describe("isOverdue", () => {
  const yesterday = Date.now() - 1000 * 60 * 60 * 24;
  const tomorrow = Date.now() + 1000 * 60 * 60 * 24;

  it("is true for a past due date on an incomplete task", () => {
    expect(isOverdue(makeTask({ status: "todo", dueDate: yesterday }))).toBe(
      true,
    );
  });

  it("is false for a future due date", () => {
    expect(isOverdue(makeTask({ status: "todo", dueDate: tomorrow }))).toBe(
      false,
    );
  });

  it("is false once the task is done, even if the due date has passed", () => {
    expect(isOverdue(makeTask({ status: "done", dueDate: yesterday }))).toBe(
      false,
    );
  });

  it("is false when there's no due date", () => {
    expect(isOverdue(makeTask({ status: "todo" }))).toBe(false);
  });
});

describe("completionPercent", () => {
  it("is 0 for a task with no assignees", () => {
    expect(
      completionPercent(makeTask({ assignees: [], completionRate: 0 })),
    ).toBe(0);
  });

  it("reflects a partial completion rate", () => {
    const task = makeTask({
      assignees: [
        { userId: "u1", name: "A", email: "a@x.com", completed: true },
        { userId: "u2", name: "B", email: "b@x.com", completed: false },
        { userId: "u3", name: "C", email: "c@x.com", completed: false },
      ],
      completionRate: 1 / 3,
    });
    expect(completionPercent(task)).toBe(33);
  });

  it("is 100 when every assignee has completed their part", () => {
    const task = makeTask({
      assignees: [
        { userId: "u1", name: "A", email: "a@x.com", completed: true },
        { userId: "u2", name: "B", email: "b@x.com", completed: true },
      ],
      completionRate: 1,
    });
    expect(completionPercent(task)).toBe(100);
  });
});
