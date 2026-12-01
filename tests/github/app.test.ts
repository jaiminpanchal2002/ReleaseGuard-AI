import { describe, it, expect } from "vitest";
import { normalizePrivateKey } from "@/lib/github/app";

describe("normalizePrivateKey", () => {
  it("turns literal backslash-n into real newlines", () => {
    expect(normalizePrivateKey("-----BEGIN KEY-----\\nabc\\n-----END KEY-----")).toBe("-----BEGIN KEY-----\nabc\n-----END KEY-----");
  });
  it("leaves a key with real newlines unchanged", () => {
    const k = "-----BEGIN KEY-----\nabc\n-----END KEY-----";
    expect(normalizePrivateKey(k)).toBe(k);
  });
});
