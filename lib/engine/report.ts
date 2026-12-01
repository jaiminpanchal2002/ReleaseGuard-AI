import type { Report } from "./types";

export function toMarkdown(r: Report): string {
  const v = r.verdict;
  return [
    `# Release report: ${r.title}`, "",
    `- Decision: **${v.decision}**`, `- Risk: ${v.risk}/100 (readiness ${v.readiness})`, `- Commit: ${r.commit}`, `- Generated: ${r.generatedAt}`, "",
    "## Reasons", ...v.reasons.map((x) => `- **${x.kind}:** ${x.text}`), "",
    "## Change", ...r.change.files.map((f) => `- ${f.path} (+${f.added} -${f.removed})`),
    `- Functions: ${r.change.functions.join(", ") || "module scope only"}`,
    ...r.change.signals.map((s) => `- [${s.severity}] ${s.title}: ${s.detail}`), "",
    "## Impacted modules", ...r.impact.modules.map((m) => `- ${m.module} (depth ${m.depth})`), "",
    "## Similar past defects", ...r.matches.map((m) => `- ${m.id} ${m.title} (score ${m.score}${m.used ? "" : ", below threshold"})`), "",
    "## Test evidence", "| Test | Critical | Status | Cases |", "|---|---|---|---|",
    ...v.outcomes.map((o) => `| ${o.id} | ${o.critical ? "yes" : "no"} | ${o.status} | ${o.cases.map((c) => `${c.status}: ${c.name}${c.error ? ` (${c.error})` : ""}`).join("<br>")} |`), "",
    "## Risk breakdown", ...v.parts.map((p) => `- ${p.key}: ${p.points}/${p.weight}${p.key === "performance" ? " (not measured in v1)" : ""}`), "",
  ].join("\n");
}
