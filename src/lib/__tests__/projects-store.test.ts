import { describe, it, expect } from "vitest";
import { canManageProject } from "../projects-store";

describe("canManageProject", () => {
  const project = { ownerId: "user-1" };

  it("allows the project owner", () => {
    expect(canManageProject(project, "user-1", "USER")).toBe(true);
  });

  it("allows an ADMIN who isn't the owner", () => {
    expect(canManageProject(project, "user-2", "ADMIN")).toBe(true);
  });

  it("allows an EDITOR who isn't the owner", () => {
    expect(canManageProject(project, "user-2", "EDITOR")).toBe(true);
  });

  it("denies a plain USER who isn't the owner", () => {
    expect(canManageProject(project, "user-2", "USER")).toBe(false);
  });
});
