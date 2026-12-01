const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseDiff, analyzeChange } = require("../../engine/changeiq");
const { impactOf } = require("../../engine/impact");
const { selectTests } = require("../../engine/testpilot");
const { buildCandidate } = require("../../engine/execute");
const { assess } = require("../../engine/decide");
const { runRelease } = require("../../engine");

const ROOT = path.join(__dirname, "../..");
const BASELINE = path.join(ROOT, "primeshop/baseline");
const diff142 = fs.readFileSync(path.join(ROOT, "scenarios/pr-142.diff"), "utf8");
const modules = require("../../data/modules.json");
const policy = require("../../data/policy.json");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rg-"));

test("parseDiff rejects paths that escape the project", () => {
  assert.throws(() => parseDiff("--- a/x\n+++ b/../../etc/passwd\n@@ -1 +1 @@\n-a\n+b\n"), /Unsafe path/);
});

test("parseDiff rejects text that is not a diff", () => {
  assert.throws(() => parseDiff("hello"), /Not a valid unified diff/);
});

test("ChangeIQ finds the changed function and the removed boundary check", () => {
  const c = analyzeChange(diff142, BASELINE);
  assert.deepEqual(c.functions, ["priceCart"]);
  assert.ok(c.signals.some((s) => s.title === "Boundary check removed" && s.severity === "high"));
  assert.ok(c.signals.some((s) => s.title.includes("refundable")));
});

test("ImpactGraph follows consumers transitively", () => {
  const i = impactOf(["checkout/pricing.js"], modules);
  assert.deepEqual(i.changed, ["checkout"]);
  assert.equal(i.modules.find((m) => m.module === "refunds").depth, 2);
  assert.ok(!i.modules.some((m) => m.module === "cart"));
});

test("BugDNA ranks the critical refund defect above the cosmetic rounding one", () => {
  const { retrieve } = require("../../engine/bugdna");
  const c = analyzeChange(diff142, BASELINE);
  const { matches } = retrieve({ tokens: c.tokens, impact: impactOf(["checkout/pricing.js"], modules), defects: require("../../data/defects.json"), ...policy.retrieval });
  const rank = (id) => matches.findIndex((m) => m.id === id);
  assert.equal(matches[0].id, "BUG-207");
  assert.ok(rank("BUG-311") < rank("BUG-279"));
  assert.ok(matches.find((m) => m.id === "BUG-311").used);
});

test("TestPilot always selects smoke tests, even with no impact", () => {
  const sel = selectTests({ modules: [] }, [], require("../../data/tests.json"));
  assert.ok(sel.filter((t) => t.smoke).every((t) => t.selected));
  assert.ok(sel.filter((t) => !t.smoke).every((t) => !t.selected));
});

test("buildCandidate applies the diff and refuses one that does not match", () => {
  const out = path.join(tmp(), "app");
  buildCandidate(BASELINE, parseDiff(diff142), out);
  assert.match(fs.readFileSync(path.join(out, "checkout/pricing.js"), "utf8"), /refundable: sub/);
  const bad = parseDiff("--- a/cart.js\n+++ b/cart.js\n@@ -1 +1 @@\n-no such line\n+x\n");
  assert.throws(() => buildCandidate(BASELINE, bad, path.join(tmp(), "app")), /does not apply/);
});

// Gate fixtures: zero risk everywhere so only the policy decides.
const quiet = { change: { signals: [] }, impact: { modules: [] }, matches: [], policy };
const one = (critical) => [{ id: "t1", file: "t1.test.js", modules: [], critical, selected: true }];

test("ReleaseGate never returns GO when a critical test failed", () => {
  const v = assess({ ...quiet, selection: one(true), run: { results: [{ testId: "t1", status: "fail" }] } });
  assert.equal(v.decision, "NO_GO");
});

test("ReleaseGate returns INCOMPLETE when evidence is missing", () => {
  assert.equal(assess({ ...quiet, selection: one(false), run: { results: [] } }).decision, "INCOMPLETE");
  assert.equal(assess({ ...quiet, selection: one(false), run: { results: [], infraError: "timeout" } }).decision, "INCOMPLETE");
});

test("ReleaseGate returns GO only with full passing evidence and low risk", () => {
  const v = assess({ ...quiet, selection: one(true), run: { results: [{ testId: "t1", status: "pass" }] } });
  assert.equal(v.decision, "GO");
});

test("integration: defective PR is blocked, fixed PR is approved", async () => {
  const runsDir = tmp();
  const bad = await runRelease("pr-142", { runsDir });
  assert.equal(bad.verdict.decision, "NO_GO");
  assert.ok(bad.verdict.outcomes.some((o) => o.id === "refunds-never-exceed-charge" && o.status === "fail"));
  const good = await runRelease("pr-143", { runsDir });
  assert.equal(good.verdict.decision, "GO");
  assert.ok(good.verdict.outcomes.every((o) => o.status === "pass"));
  assert.ok(fs.existsSync(path.join(runsDir, good.runId, "report.md")));
});
