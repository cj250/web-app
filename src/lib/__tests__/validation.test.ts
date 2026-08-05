import { describe, it, expect } from "vitest";
import { isValidEmail, passwordIssue, nameIssue } from "../validation";

describe("isValidEmail", () => {
  it("accepts well-formed emails", () => {
    expect(isValidEmail("admin@tasks.app")).toBe(true);
    expect(isValidEmail("collin.kimbugwe@gmail.com")).toBe(true);
  });

  it("rejects malformed emails", () => {
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("missing@domain")).toBe(false);
    expect(isValidEmail("@nodomain.com")).toBe(false);
    expect(isValidEmail("")).toBe(false);
  });

  it("rejects excessively long emails", () => {
    const long = "a".repeat(250) + "@example.com";
    expect(isValidEmail(long)).toBe(false);
  });
});

describe("passwordIssue", () => {
  it("returns null for a valid password", () => {
    expect(passwordIssue("longenoughpassword")).toBeNull();
  });

  it("flags passwords shorter than 8 characters", () => {
    expect(passwordIssue("short")).toMatch(/at least 8/);
  });

  it("flags passwords over the max length", () => {
    expect(passwordIssue("a".repeat(300))).toMatch(/too long/);
  });
});

describe("nameIssue", () => {
  it("returns null for a valid name", () => {
    expect(nameIssue("Collin")).toBeNull();
  });

  it("flags an empty name", () => {
    expect(nameIssue("")).toMatch(/required/);
  });

  it("flags an excessively long name", () => {
    expect(nameIssue("a".repeat(200))).toMatch(/too long/);
  });
});
