import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseConfig } from "@/lib/config/schema";
import { defectsFromUpload } from "@/lib/defects/import";

describe("make-demo-repo", () => {
  it("produces a repo with a valid config, the workflow, tests and defects", () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "psd-"));
    const repo = path.join(out, "primeshop-demo");
    execFileSync(process.execPath, ["scripts/make-demo-repo.mjs", repo]);
    const cfg = parseConfig(fs.readFileSync(path.join(repo, ".releaseguard.yml"), "utf8"));
    if (!cfg.ok) throw new Error(cfg.errors.join("; "));
    expect(cfg.config.tests).toHaveLength(13);
    for (const t of cfg.config.tests) expect(fs.existsSync(path.join(repo, t.file)), t.file).toBe(true);
    expect(fs.existsSync(path.join(repo, ".github/workflows/releaseguard.yml"))).toBe(true);
    expect(defectsFromUpload(fs.readFileSync(path.join(out, "defects.csv"), "utf8"), "csv")).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(out, "primeshop-pr-142.diff"), "utf8")).toContain("+++ b/src/checkout/pricing.js");
  });
});
