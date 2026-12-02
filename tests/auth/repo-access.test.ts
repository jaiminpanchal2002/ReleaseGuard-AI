import { describe, it, expect } from "vitest";
import { canWrite } from "@/lib/auth/repo-access";

describe("canWrite", () => {
  it("grants access to people who can push, maintain or administer", () => {
    expect(canWrite({ push: true })).toBe(true);
    expect(canWrite({ maintain: true })).toBe(true);
    expect(canWrite({ admin: true, push: false })).toBe(true);
  });
  it("refuses read-only collaborators and missing permissions", () => {
    expect(canWrite({ admin: false, maintain: false, push: false })).toBe(false);
    expect(canWrite(undefined)).toBe(false);
  });
});
