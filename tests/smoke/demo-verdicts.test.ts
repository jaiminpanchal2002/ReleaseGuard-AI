import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defectsFromUpload } from "@/lib/defects/import";
import { FakeGitHub, FakeStore } from "@/lib/pipeline/fakes";
import { startAnalysis } from "@/lib/pipeline/phase-a";
import { finishAnalysis } from "@/lib/pipeline/phase-b";
import { WORKFLOW_FILE, type PrFile } from "@/lib/pipeline/ports";
import type { Defect } from "@/lib/engine/types";

const root = path.resolve(__dirname, "../..");
const git = (cwd: string, args: string[]) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, stdio: "ignore" });

// Unified diff -> GitHub-style PR files (patch = hunks only, starting at the first @@).
function prFilesFromPatch(text: string): PrFile[] {
  return text
    .split(/^(?=diff --git )/m)
    .filter((s) => s.startsWith("diff --git "))
    .map((s) => {
      const filename = /^\+\+\+ b\/(.+)$/m.exec(s)![1].trim();
      const at = s.indexOf("\n@@");
      return { filename, status: "modified", patch: at < 0 ? undefined : s.slice(at + 1).replace(/\n$/, "") };
    });
}

function filesUnder(dir: string, prefix = ""): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}

let base: string;
let repo: string;
let defects: Defect[];

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "rg-verdicts-"));
  repo = path.join(base, "primeshop-demo");
  execFileSync(process.execPath, [path.join(root, "scripts/make-demo-repo.mjs"), repo], { cwd: root, stdio: "ignore" });
  const up = defectsFromUpload(fs.readFileSync(path.join(base, "defects.csv"), "utf8"), "csv");
  if (!up.ok) throw new Error(up.errors.join("; "));
  defects = up.rows.map((r) => ({ id: r.externalRef ?? "", module: r.module, severity: r.severity, verified: true, title: r.title, description: r.description ?? "", tests: r.tests ?? [] }));
}, 60_000);

afterAll(() => {
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

async function verdictFor(n: number) {
  const read = (p: string) => fs.readFileSync(path.join(repo, p), "utf8");
  const gh = new FakeGitHub();
  const store = new FakeStore();
  store.defects = defects;
  gh.files.set("main:.releaseguard.yml", read(".releaseguard.yml"));
  gh.files.set(`main:${WORKFLOW_FILE}`, read(WORKFLOW_FILE));
  for (const f of filesUnder(path.join(repo, "src"), "src/")) gh.files.set(`main:${f}`, read(f));
  const diffText = fs.readFileSync(path.join(base, `primeshop-pr-${n}.diff`), "utf8");
  gh.pr = { headSha: `pr-${n}-head`, headRef: `feature/pr-${n}`, baseRef: "main", title: `PR ${n}`, fromFork: false };
  gh.prFiles = prFilesFromPatch(diffText);
  const deps = { gh, store, appUrl: "https://rg.test", now: () => new Date() };

  const row = await startAnalysis(deps, { repo: store.repo, prNumber: n, trigger: "manual" });
  expect(row.state, row.error ?? "").toBe("testing");
  const testFiles = gh.dispatched[0].inputs.tests.split(" ");

  // Real JUnit: apply the PR diff to a copy of the built repo and run the dispatched test files.
  const copy = path.join(base, `pr-${n}`);
  fs.cpSync(repo, copy, { recursive: true });
  git(copy, ["init", "-q"]);
  git(copy, ["add", "-A"]);
  git(copy, ["commit", "-qm", "base"]);
  git(copy, ["apply", path.join(base, `primeshop-pr-${n}.diff`)]);
  const junit = path.join(base, `junit-${n}.xml`);
  try {
    execFileSync(process.execPath, ["--test", "--test-reporter=junit", `--test-reporter-destination=${junit}`, ...testFiles], { cwd: copy, stdio: "ignore" });
  } catch { /* failing tests exit non-zero; the JUnit file still holds the results */ }
  gh.artifact = fs.readFileSync(junit, "utf8");

  const decided = await finishAnalysis(deps, { repo: store.repo, analysisId: row.id, workflowRunId: 1, conclusion: null });
  expect(decided, "analysis row").not.toBeNull();
  if (decided!.state === "incomplete") throw new Error(`analysis incomplete: ${decided!.error}`);
  return decided!;
}

describe("demo verdicts (real pipeline, built demo repo)", () => {
  it("PR #142 (per-item coupon, refund over charge) is NO_GO", async () => {
    const row = await verdictFor(142);
    expect(row.decision).toBe("NO_GO");
  }, 120_000);

  it("PR #143 is GO", async () => {
    const row = await verdictFor(143);
    expect(row.decision).toBe("GO");
  }, 120_000);
});
