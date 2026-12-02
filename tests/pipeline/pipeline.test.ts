import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FakeGitHub, FakeStore } from "@/lib/pipeline/fakes";
import { startAnalysis, diffFromFiles, markIncomplete, mapLimit } from "@/lib/pipeline/phase-a";
import { finishAnalysis } from "@/lib/pipeline/phase-b";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

const demo = path.join(__dirname, "../../demo");
const CONFIG = `version: 1
test_command: "node --test --test-reporter=junit --test-reporter-destination=junit.xml {tests}"
junit_path: junit.xml
modules:
  checkout: { paths: ["checkout/**"], consumers: [payments, orders, inventory] }
  payments: { paths: ["payments.js"], consumers: [refunds] }
  orders: { paths: ["orders.js"], consumers: [refunds] }
  inventory: { paths: ["inventory.js"] }
  refunds: { paths: ["refunds.js"] }
  cart: { paths: ["cart.js", "money.js"], consumers: [checkout] }
tests:
  - { file: tests/smoke-checkout.test.js, modules: [checkout], smoke: true, critical: true }
  - { file: tests/refunds-never-exceed-charge.test.js, modules: [refunds], critical: true }
  - { file: tests/cart-quantity-limit.test.js, modules: [cart] }
`;
// Turn the demo's unified diff into GitHub "PR files" (patch = hunks only)
const prFilesFromDiff = (text: string) => [{ filename: "checkout/pricing.js", status: "modified", patch: text.slice(text.indexOf("@@")) }];

let gh: FakeGitHub, store: FakeStore;
const deps = () => ({ gh, store, appUrl: "https://rg.test", now: () => new Date() });
beforeEach(() => {
  gh = new FakeGitHub(); store = new FakeStore();
  gh.files.set("main:.releaseguard.yml", CONFIG);
  gh.files.set(`main:${WORKFLOW_FILE}`, "name: ReleaseGuard");
  gh.files.set("main:checkout/pricing.js", fs.readFileSync(path.join(demo, "primeshop/baseline/checkout/pricing.js"), "utf8"));
  gh.prFiles = prFilesFromDiff(fs.readFileSync(path.join(demo, "scenarios/pr-142.diff"), "utf8"));
});

describe("diffFromFiles", () => {
  it("rebuilds a unified diff and skips files without a patch", () => {
    const d = diffFromFiles([{ filename: "a.js", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }, { filename: "img.png", status: "added" }]);
    expect(d).toBe("diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-a\n+b\n");
  });
});

describe("mapLimit", () => {
  it("keeps order and never runs more than the limit at once", async () => {
    let live = 0, peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 5, async (n) => {
      live++; peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--; return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]);
    expect(peak).toBe(5);
  });
});

describe("Phase A", () => {
  it("fetches at most 30 base files, 5 at a time", async () => {
    gh.prFiles = Array.from({ length: 40 }, (_, i) => ({ filename: `checkout/f${i}.js`, status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }));
    const orig = gh.getFileText.bind(gh);
    let live = 0, peak = 0; const fetched: string[] = [];
    gh.getFileText = async (r, p, ref) => {
      if (ref !== "main" || !p.startsWith("checkout/f")) return orig(r, p, ref);
      fetched.push(p); live++; peak = Math.max(peak, live);
      await new Promise((res) => setTimeout(res, 2));
      live--; return "x";
    };
    await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(fetched).toHaveLength(30);
    expect(peak).toBe(5);
  });
  it("analyses, opens an in-progress check and dispatches only registered tests", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.state).toBe("testing");
    expect(gh.checks[0].out.status).toBe("in_progress");
    expect(gh.dispatched[0]).toEqual({ ref: store.repo.defaultBranch, inputs: { analysis_id: row.id, head_sha: "abc1234", tests: "tests/smoke-checkout.test.js tests/refunds-never-exceed-charge.test.js" } });
  });
  it("is idempotent for the same head SHA", async () => {
    const a = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    const b = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(b.id).toBe(a.id);
    expect(gh.dispatched).toHaveLength(1);
  });
  it("supersedes the analysis of an older commit", async () => {
    const a = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.pr = { ...gh.pr, headSha: "def5678" };
    await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect((await store.getAnalysis(a.id))!.state).toBe("superseded");
  });
  it("INCOMPLETE when the config is missing", async () => {
    gh.files.delete("main:.releaseguard.yml");
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect([row.state, row.decision]).toEqual(["incomplete", "INCOMPLETE"]);
    expect(gh.checks.at(-1)!.out.conclusion).toBe("action_required");
    // The check run sends people straight to the setup page.
    expect(gh.checks.at(-1)!.out.detailsUrl).toBe(`https://rg.test/app/repos/${store.repo.id}`);
    expect(gh.checks.at(-1)!.out.summary).toContain("Finish setting up ReleaseGuard");
  });
  it("INCOMPLETE when the workflow cannot be dispatched", async () => {
    gh.failDispatch = true;
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.decision).toBe("INCOMPLETE");
    expect(row.error).toMatch(/could not start tests/);
  });
});

describe("fork pull requests", () => {
  it("a webhook-triggered fork PR ends INCOMPLETE without dispatching, and its check run is completed", async () => {
    gh.pr = { ...gh.pr, fromFork: true };
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect([row.state, row.decision, row.error]).toEqual(["incomplete", "INCOMPLETE", "Fork pull request: a maintainer must start this analysis from ReleaseGuard."]);
    expect(gh.dispatched).toHaveLength(0);
    expect(gh.checks[0].out.status).toBe("in_progress");
    expect(gh.checks.at(-1)!.out.status).toBe("completed");
  });
  it("the webhook fork hint alone is enough to stop dispatch", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook", fromFork: true });
    expect(row.decision).toBe("INCOMPLETE");
    expect(gh.dispatched).toHaveLength(0);
  });
  it("a manually started fork PR proceeds to testing", async () => {
    gh.pr = { ...gh.pr, fromFork: true };
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "manual" });
    expect(row.state).toBe("testing");
    expect(gh.dispatched).toHaveLength(1);
  });
});

describe("Phase B", () => {
  const junit = (refundsFails: boolean) => `<testsuites>
    <testcase name="checkout charges subtotal" file="/w/tests/smoke-checkout.test.js" time="0.01"/>
    <testcase name="refund never exceeds charge" file="/w/tests/refunds-never-exceed-charge.test.js" time="0.01">${refundsFails ? '<failure message="refund 90.00 exceeds captured charge 36.00"/>' : ""}</testcase>
  </testsuites>`;
  it("NO_GO when a critical test fails, and completes the check as failure", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(true);
    const done = await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "failure" });
    expect(done!.decision).toBe("NO_GO");
    expect(gh.checks.at(-1)!.out).toMatchObject({ status: "completed", conclusion: "failure" });
  });
  it("GO when every selected test passes", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(false);
    const done = await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success" });
    expect(done!.decision).toBe("GO");
    expect(done!.risk!).toBeLessThan(40); // below the default review band
  });
  it("INCOMPLETE when the artifact is missing", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "failure" }))!.decision).toBe("INCOMPLETE");
  });
  it("ignores a run whose head branch is not the default branch", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(false);
    expect(await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success", headBranch: "feature" })).toBeNull();
    expect((await store.getAnalysis(row.id))!.state).toBe("testing");
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 78, conclusion: "success", headBranch: "main" }))!.state).toBe("decided");
  });
  it("ignores a run created before the analysis (re)started", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(true);
    const stale = new Date(row.createdAt.getTime() - 60_000);
    expect(await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 70, conclusion: "failure", runCreatedAt: stale })).toBeNull();
    expect((await store.getAnalysis(row.id))!.state).toBe("testing");
    const fresh = new Date(row.createdAt.getTime() + 5_000);
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 71, conclusion: "failure", runCreatedAt: fresh }))!.decision).toBe("NO_GO");
  });
  it("ignores runs for superseded analyses", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    await store.updateAnalysis(row.id, { state: "superseded" });
    expect(await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success" })).toBeNull();
  });
});

describe("timeouts", () => {
  it("marks analyses stuck in testing as INCOMPLETE", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    await store.updateAnalysis(row.id, { createdAt: new Date(Date.now() - 31 * 60 * 1000) });
    expect(await expireStaleAnalyses(deps())).toBe(1);
    expect((await store.getAnalysis(row.id))!).toMatchObject({ state: "incomplete", decision: "INCOMPLETE" });
  });
});

describe("hardening", () => {
  const start = () => startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
  const junitOk = `<testsuites><testcase name="a" file="/w/tests/smoke-checkout.test.js"/><testcase name="b" file="/w/tests/refunds-never-exceed-charge.test.js"/></testsuites>`;

  it("retries a failing GitHub call once and then succeeds", async () => {
    const orig = gh.getFileText.bind(gh); let n = 0;
    gh.getFileText = async (...a: Parameters<typeof orig>) => { if (n++ === 0) throw new Error("502"); return orig(...a); };
    expect((await start()).state).toBe("testing");
  });
  it("INCOMPLETE with the error recorded when GitHub keeps failing", async () => {
    gh.getPrFiles = async () => { throw new Error("rate limited"); };
    const row = await start();
    expect([row.decision, row.error]).toEqual(["INCOMPLETE", "Analysis failed: rate limited"]);
  });
  it("INCOMPLETE if creating the check run fails, and markIncomplete survives a failing check update", async () => {
    gh.createCheckRun = async () => { throw new Error("no checks permission"); };
    const row = await start();
    expect(row.decision).toBe("INCOMPLETE");
    expect(row.error).toMatch(/no checks permission/);
  });
  it("records a failed check-run update on the row instead of throwing", async () => {
    gh.updateCheckRun = async () => { throw new Error("boom"); };
    gh.files.delete("main:.releaseguard.yml");
    const row = await start();
    expect(row.decision).toBe("INCOMPLETE");
    expect(row.error).toMatch(/; check run update failed: boom$/);
  });
  it("Phase B failure becomes INCOMPLETE", async () => {
    const row = await start();
    gh.downloadArtifactFile = async () => { throw new Error("artifact gone"); };
    const done = await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 1, conclusion: "success" });
    expect([done!.decision, done!.error]).toEqual(["INCOMPLETE", "Deciding failed: artifact gone"]);
  });
  it("a superseded row is not revived by a late Phase A write", async () => {
    const orig = gh.createCheckRun.bind(gh);
    gh.createCheckRun = async (...a: Parameters<typeof orig>) => { for (const r of store.rows.values()) r.state = "superseded"; return orig(...a); };
    const row = await start();
    expect(row.state).toBe("superseded");
    expect(gh.dispatched).toHaveLength(0);
  });
  it("a timeout sweep does not overwrite a decided row", async () => {
    const row = await start();
    gh.artifact = junitOk;
    await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 5, conclusion: "success" });
    const before = await store.getAnalysis(row.id);
    const after = await markIncomplete(deps(), store.repo, { ...before!, state: "testing" }, "late");
    expect(after.decision).toBe(before!.decision);
    expect(after.state).toBe("decided");
    expect(after.error).toBeNull();
  });
  it("expires rows stuck in analysing too", async () => {
    const row = await store.insertAnalysis({ repoId: 1, prNumber: 1, headSha: "x", title: "t", trigger: "webhook", state: "analysing", stages: {}, decision: null, risk: null, checkRunId: null, workflowRunId: null, error: null });
    await store.updateAnalysis(row.id, { createdAt: new Date(Date.now() - 31 * 60 * 1000) });
    expect(await expireStaleAnalyses(deps())).toBe(1);
    expect((await store.getAnalysis(row.id))!).toMatchObject({ state: "incomplete", error: "The analysis did not finish within 30 minutes." });
  });
  it("one failing row does not stop the timeout sweep", async () => {
    const old = new Date(Date.now() - 31 * 60 * 1000);
    const mk = async (pr: number) => store.updateAnalysis((await store.insertAnalysis({ repoId: 1, prNumber: pr, headSha: `s${pr}`, title: "t", trigger: "webhook", state: "testing", stages: {}, decision: null, risk: null, checkRunId: null, workflowRunId: null, error: null })).id, { createdAt: old });
    const [a, b] = [await mk(1), await mk(2)];
    vi.spyOn(store, "repoById").mockRejectedValueOnce(new Error("db down"));
    expect(await expireStaleAnalyses(deps())).toBe(1);
    expect([(await store.getAnalysis(a.id))!.state, (await store.getAnalysis(b.id))!.state].sort()).toEqual(["incomplete", "testing"]);
  });
  it("manual re-run after INCOMPLETE reuses the same row and gets a new decision", async () => {
    gh.files.delete("main:.releaseguard.yml");
    const a = await start();
    expect(a.decision).toBe("INCOMPLETE");
    expect((await start()).id).toBe(a.id); // webhook does not re-run
    gh.files.set("main:.releaseguard.yml", CONFIG);
    const b = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "manual" });
    expect(b.id).toBe(a.id);
    expect([b.state, b.decision, b.error]).toEqual(["testing", null, null]);
    expect(store.rows.size).toBe(1);
  });
  it("push A, push B, push A again reuses A's row", async () => {
    const a = await start();
    gh.pr = { ...gh.pr, headSha: "def5678" };
    const b = await start();
    expect(b.id).not.toBe(a.id);
    gh.pr = { ...gh.pr, headSha: "abc1234" };
    const a2 = await start();
    expect(a2.id).toBe(a.id);
    expect(a2.state).toBe("testing");
    expect((await store.getAnalysis(b.id))!.state).toBe("superseded");
    expect(store.rows.size).toBe(2);
  });
  it("a patchless file under a mapped module still dispatches that module's tests", async () => {
    gh.prFiles = [{ filename: "refunds.js", status: "modified" }];
    const row = await start();
    expect([row.state, row.error]).toEqual(["testing", null]);
    expect(gh.dispatched[0].inputs.tests).toContain("tests/refunds-never-exceed-charge.test.js");
    expect((row.stages as { unpatched: string[] }).unpatched).toEqual(["refunds.js"]);
  });
});

describe("re-run timeout clock", () => {
  it("a manual re-run of an old row is not expired by the next sweep", async () => {
    gh.files.delete("main:.releaseguard.yml");
    const a = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(a.decision).toBe("INCOMPLETE");
    await store.updateAnalysis(a.id, { createdAt: new Date(Date.now() - 31 * 60 * 1000) });
    gh.files.set("main:.releaseguard.yml", CONFIG);
    const b = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "manual" });
    expect(b.id).toBe(a.id);
    expect(await expireStaleAnalyses(deps())).toBe(0);
    expect((await store.getAnalysis(a.id))!.state).toBe("testing");
  });
});
