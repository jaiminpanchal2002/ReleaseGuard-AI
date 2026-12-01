import type { AnalysisRow } from "@/lib/pipeline/ports";
import type { Verdict } from "@/lib/engine/types";

const CONCLUSION = { GO: "success", REVIEW: "neutral", NO_GO: "failure", INCOMPLETE: "action_required" } as const;

export function checkRunOutput(row: AnalysisRow, appUrl: string) {
  const v = row.stages.verdict as Verdict | undefined;
  const decision = row.decision ?? "INCOMPLETE";
  const lines = [
    `**${decision}**${row.risk !== null ? ` · risk ${row.risk}/100` : ""}`, "",
    ...(v?.reasons ?? [{ kind: "Evidence", text: row.error ?? "Analysis did not finish." }]).map((r) => `- **${r.kind}:** ${r.text}`), "",
    ...(v ? ["| Test | Critical | Result |", "|---|---|---|", ...v.outcomes.map((o) => `| \`${o.id}\` | ${o.critical ? "yes" : "no"} | ${o.status} |`), ""] : []),
    `[Open the full analysis](${appUrl}/app/analyses/${row.id})`,
  ];
  return { conclusion: CONCLUSION[decision], title: `ReleaseGuard: ${decision}`, summary: lines.join("\n") };
}
