import { describe, it, expect } from "vitest";
import fs from "node:fs";

describe("static assets moved", () => {
  it("presentation, media, pdf and demo exist under public/", () => {
    for (const f of ["public/presentation/index.html", "public/presentation/media/releaseguard-walkthrough.mp4", "public/presentation/ReleaseGuard-AI-Presentation.pdf", "public/demo/index.html"]) {
      expect(fs.existsSync(f), f).toBe(true);
    }
  });
});

describe("old URLs", () => {
  it("redirect permanently to the new presentation and demo paths", async () => {
    const { default: config } = await import("@/next.config");
    expect(await config.redirects!()).toEqual(expect.arrayContaining([
      { source: "/presentation/ReleaseGuard-AI-Presentation.html", destination: "/", permanent: true },
      { source: "/demo/ui/index.html", destination: "/demo", permanent: true },
    ]));
  });
});

describe("demo bootstrap route", () => {
  it("returns two scenarios", async () => {
    const { GET } = await import("@/app/api/bootstrap/route");
    const body = await GET().json();
    expect(body.scenarios.map((s: { id: string }) => s.id)).toEqual(["pr-142", "pr-143"]);
  });
});
