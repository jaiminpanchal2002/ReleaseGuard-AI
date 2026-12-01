import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FakeGitHub, FakeStore } from "@/lib/pipeline/fakes";
import { startAnalysis, diffFromFiles } from "@/lib/pipeline/phase-a";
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

describe("Phase A", () => {
  it("analyses, opens an in-progress check and dispatches only registered tests", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.state).toBe("testing");
    expect(gh.checks[0].out.status).toBe("in_progress");
    expect(gh.dispatched[0]).toEqual({ ref: "feature", inputs: { analysis_id: row.id, head_sha: "abc1234", tests: "tests/smoke-checkout.test.js tests/refunds-never-exceed-charge.test.js" } });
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
  });
  it("INCOMPLETE when the workflow cannot be dispatched", async () => {
    gh.failDispatch = true;
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.decision).toBe("INCOMPLETE");
    expect(row.error).toMatch(/could not start tests/);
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
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success" }))!.decision).not.toBe("INCOMPLETE");
  });
  it("INCOMPLETE when the artifact is missing", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "failure" }))!.decision).toBe("INCOMPLETE");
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
