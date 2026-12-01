import { describe, it, expect } from "vitest";
import { sameOrigin } from "@/lib/auth/session";

describe("sameOrigin", () => {
  it("accepts same-origin posts and rejects cross-site ones", () => {
    process.env.APP_URL = "https://rg.example";
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST", headers: { origin: "https://rg.example" } }))).toBe(true);
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST", headers: { origin: "https://evil.example" } }))).toBe(false);
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST" }))).toBe(false);
  });
});
