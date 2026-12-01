// ReleaseGuard engine. One interface: runRelease(scenarioId, { onStage, pace }) -> report.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { analyzeChange } = require("./changeiq");
const { impactOf } = require("./impact");
const { retrieve } = require("./bugdna");
const { selectTests } = require("./testpilot");
const { buildCandidate, runTests } = require("./execute");
const { assess } = require("./decide");

const ROOT = fs.existsSync(path.join(__dirname, "..", "data")) ? path.join(__dirname, "..") : path.join(process.cwd(), "demo");
const BASELINE = path.join(ROOT, "primeshop", "baseline");
const TESTS_DIR = path.join(ROOT, "tests", "primeshop");
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "data", f), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const listScenarios = () => load("scenarios.json");

async function runRelease(scenarioId, { onStage = () => {}, pace = 0, runsDir = path.join(ROOT, "runs") } = {}) {
  const scenario = listScenarios().find((s) => s.id === scenarioId);
  if (!scenario) throw new Error(`Unknown scenario ${scenarioId}`);
  const policy = load("policy.json");
  const diff = fs.readFileSync(path.join(ROOT, "scenarios", scenario.diff), "utf8");
  const commit = crypto.createHash("sha1").update(diff).digest("hex").slice(0, 7);
  const runId = `${scenario.id}-${Date.now()}`;
  const runDir = path.join(runsDir, runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, "change.diff"), diff);

  // Pacing only spaces out the stages so an audience can follow; it never changes results.
  const emit = async (stage, data) => { onStage(stage, data); if (pace) await sleep(pace); };

  await emit("pr", { ...scenario, commit, runId });

  const change = analyzeChange(diff, BASELINE);
  await emit("change", { files: change.files, functions: change.functions, signals: change.signals, diff });

  const impact = impactOf(change.files.map((f) => f.path), load("modules.json"));
  await emit("impact", impact);

  const { matches, unverifiedSkipped } = retrieve({ tokens: change.tokens, impact, defects: load("defects.json"), ...policy.retrieval });
  await emit("bugdna", { matches, unverifiedSkipped });

  const selection = selectTests(impact, matches, load("tests.json"));
  const selected = selection.filter((t) => t.selected);
  await emit("selection", { total: selection.length, tests: selection });

  let run;
  try {
    const appDir = path.join(runDir, "app");
    buildCandidate(BASELINE, change.parsed, appDir);
    onStage("execution:start", { commit, tests: selected.map((t) => t.id) });
    run = await runTests({ appDir, testsDir: TESTS_DIR, tests: selected, ...policy.execution }, (r) => onStage("test", r));
  } catch (e) {
    run = { results: [], stdout: "", stderr: "", infraError: `Build failed: ${e.message}` };
  }
  fs.writeFileSync(path.join(runDir, "test-output.log"), `${run.stdout}\n--- stderr ---\n${run.stderr}`);
  await emit("execution", { commit, durationMs: run.durationMs, infraError: run.infraError, results: run.results });

  const verdict = assess({ change, impact, matches, selection, run, policy });
  await emit("risk", { risk: verdict.risk, readiness: verdict.readiness, parts: verdict.parts, bands: policy.bands });

  const report = {
    runId, generatedAt: new Date().toISOString(), scenario, commit,
    change: { files: change.files, functions: change.functions, signals: change.signals },
    impact, bugdna: { matches, unverifiedSkipped },
    selection: selected.map(({ id, reasons, critical }) => ({ id, reasons, critical })),
    execution: { durationMs: run.durationMs, infraError: run.infraError, results: run.results },
    verdict,
  };
  const reportMd = toMarkdown(report);
  fs.writeFileSync(path.join(runDir, "report.json"), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(runDir, "report.md"), reportMd);
  // The report travels with the final event: serverless instances don't share disk, so a later download request could miss it.
  onStage("gate", { decision: verdict.decision, reasons: verdict.reasons, runId, report, reportMd });
  return report;
}

function toMarkdown(r) {
  const v = r.verdict;
  return [
    `# Release report: PR #${r.scenario.number} ${r.scenario.title}`,
    "",
    `- Decision: **${v.decision}**`,
    `- Risk: ${v.risk}/100 (readiness ${v.readiness})`,
    `- Build: ${r.commit} (baseline + change.diff)`,
    `- Generated: ${r.generatedAt}`,
    "",
    "## Reasons",
    ...v.reasons.map((x) => `- **${x.kind}:** ${x.text}`),
    "",
    "## Change",
    ...r.change.files.map((f) => `- ${f.path} (+${f.added} -${f.removed})`),
    `- Functions: ${r.change.functions.join(", ") || "module scope only"}`,
    ...r.change.signals.map((s) => `- [${s.severity}] ${s.title}: ${s.detail}`),
    "",
    "## Impacted modules",
    ...r.impact.modules.map((m) => `- ${m.module} (depth ${m.depth})`),
    "",
    "## Similar past defects",
    ...r.bugdna.matches.map((m) => `- ${m.id} ${m.title} (score ${m.score}${m.used ? "" : ", below threshold"})`),
    "",
    "## Test evidence",
    "| Test | Critical | Status | Cases |",
    "|---|---|---|---|",
    ...v.outcomes.map((o) => `| ${o.id} | ${o.critical ? "yes" : "no"} | ${o.status} | ${o.cases.map((c) => `${c.status}: ${c.name}${c.error ? ` (${c.error})` : ""}`).join("<br>")} |`),
    "",
    "## Risk breakdown",
    ...v.parts.map((p) => `- ${p.key}: ${p.points}/${p.weight}${p.key === "performance" ? " (not measured in this demo)" : ""}`),
    "",
  ].join("\n");
}

module.exports = { runRelease, listScenarios };
