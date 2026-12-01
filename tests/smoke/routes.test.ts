import { describe, it, expect } from "vitest";
import fs from "node:fs";

describe("static assets moved", () => {
  it("presentation, media, pdf and demo exist under public/", () => {
    for (const f of ["public/presentation/index.html", "public/presentation/media/releaseguard-walkthrough.mp4", "public/presentation/ReleaseGuard-AI-Presentation.pdf", "public/demo/index.html"]) {
      expect(fs.existsSync(f), f).toBe(true);
    }
  });
});

describe("demo bootstrap route", () => {
  it("returns two scenarios", async () => {
    const { GET } = await import("@/app/api/bootstrap/route");
    const body = await GET().json();
    expect(body.scenarios.map((s: { id: string }) => s.id)).toEqual(["pr-142", "pr-143"]);
  });
});
