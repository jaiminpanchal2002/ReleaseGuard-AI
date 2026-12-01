// RiskIQ + ReleaseGate: deterministic score, then policy. Policy always wins over the score.
const CHANGE_SEV = { high: 0.8, medium: 0.4, low: 0.2 };
const DEFECT_SEV = { critical: 1, high: 0.85, medium: 0.6, low: 0.4 };

function assess({ change, impact, matches, selection, run, policy }) {
  const selected = selection.filter((t) => t.selected);
  const outcomes = selected.map((t) => {
    const cases = run.results.filter((r) => r.testId === t.id);
    const status = cases.length === 0 ? "missing" : cases.some((c) => c.status === "fail") ? "fail" : "pass";
    return { id: t.id, critical: t.critical, status, cases };
  });
  const failed = outcomes.filter((o) => o.status === "fail");
  const missing = outcomes.filter((o) => o.status === "missing");
  const criticalFailed = failed.filter((o) => o.critical);

  const coveredMods = new Set(selected.flatMap((t) => t.modules));
  const uncovered = impact.modules.map((m) => m.module).filter((m) => !coveredMods.has(m));

  const signals = {
    tests: criticalFailed.length ? 1 : Math.min(1, failed.length * 0.5),
    change: Math.min(1, change.signals.reduce((s, x) => s + CHANGE_SEV[x.severity], 0) / 2),
    history: matches.filter((m) => m.used).reduce((mx, m) => Math.max(mx, m.score * DEFECT_SEV[m.severity]), 0),
    coverage: impact.modules.length ? uncovered.length / impact.modules.length : 0,
    performance: 0, // not measured in this demo: PerfWatch/JMeter is not wired up
  };
  const parts = Object.entries(policy.weights).map(([key, weight]) => ({
    key, weight, signal: +signals[key].toFixed(2), points: Math.round(weight * signals[key]),
  }));
  const risk = parts.reduce((s, p) => s + p.points, 0);

  const reasons = [];
  let decision;
  if (criticalFailed.length) {
    decision = "NO_GO";
    reasons.push({ kind: "Policy", text: `Critical test failed: ${criticalFailed.map((o) => o.id).join(", ")}. This blocks the release whatever the score.` });
  } else if (run.infraError || missing.length) {
    decision = "INCOMPLETE";
    reasons.push({ kind: "Evidence", text: run.infraError || `No results for: ${missing.map((o) => o.id).join(", ")}` });
  } else if (risk >= policy.bands.noGo) {
    decision = "NO_GO";
    reasons.push({ kind: "Risk", text: `Risk ${risk} is at or above the blocking threshold ${policy.bands.noGo}.` });
  } else if (risk >= policy.bands.review || failed.length) {
    decision = "REVIEW";
    reasons.push({ kind: "Risk", text: failed.length ? `Non-critical failures: ${failed.map((o) => o.id).join(", ")}.` : `Risk ${risk} is in the review band.` });
  } else {
    decision = "GO";
    reasons.push({ kind: "Policy", text: "All mandatory checks passed and every selected test ran." });
  }

  const top = matches.find((m) => m.used);
  if (top) reasons.push({ kind: "History", text: `Closest past defect ${top.id} (${top.severity}, ${top.module}) scored ${top.score}.` });
  const passed = outcomes.filter((o) => o.status === "pass").length;
  reasons.push({ kind: "Evidence", text: `${outcomes.length - missing.length} of ${outcomes.length} selected tests executed: ${passed} passed, ${failed.length} failed.` });
  if (uncovered.length) reasons.push({ kind: "Coverage", text: `No tests for impacted modules: ${uncovered.join(", ")}.` });

  return { decision, risk, readiness: 100 - risk, parts, outcomes, reasons, uncovered };
}

module.exports = { assess };
