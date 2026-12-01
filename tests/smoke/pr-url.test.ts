import { describe, it, expect } from "vitest";
import { parsePrUrl } from "@/lib/github/pr-url";

describe("parsePrUrl", () => {
  it("accepts github.com PR links only", () => {
    expect(parsePrUrl("https://github.com/acme/shop/pull/42")).toEqual({ fullName: "acme/shop", prNumber: 42 });
    expect(parsePrUrl("https://github.com/acme/shop/pull/42/files")).toEqual({ fullName: "acme/shop", prNumber: 42 });
    expect(parsePrUrl("https://evil.com/acme/shop/pull/42")).toBeNull();
    expect(parsePrUrl("not a url")).toBeNull();
  });
});
