import { describe, it, expect } from "vitest";
import { validateTitle, isOverdue, MAX_TITLE } from "../use-tasks";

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
    expect(isOverdue({ status: "todo", dueDate: yesterday } as any)).toBe(true);
  });

  it("is false for a future due date", () => {
    expect(isOverdue({ status: "todo", dueDate: tomorrow } as any)).toBe(false);
  });

  it("is false once the task is done, even if the due date has passed", () => {
    expect(isOverdue({ status: "done", dueDate: yesterday } as any)).toBe(false);
  });

  it("is false when there's no due date", () => {
    expect(isOverdue({ status: "todo" } as any)).toBe(false);
  });
});
