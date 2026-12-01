import { assess } from "@/lib/engine/decide";
import { parseJUnit } from "@/lib/junit/parse";
import { parseConfig } from "@/lib/config/schema";
import { checkRunOutput } from "@/lib/github/checks";
import { markIncomplete } from "./phase-a";
import { withRetry } from "./retry";
import { ARTIFACT, type AnalysisRow, type Deps, type RepoRef } from "./ports";
import type { ChangeResult, ImpactResult, Match, Policy, SelectedTest } from "@/lib/engine/types";

export async function finishAnalysis(deps: Deps, { repo, analysisId, workflowRunId }: { repo: RepoRef; analysisId: string; workflowRunId: number; conclusion: string | null }): Promise<AnalysisRow | null> {
  let row = await deps.store.getAnalysis(analysisId);
  if (!row || row.repoId !== repo.id || row.state !== "testing") return null; // superseded, finished or not ours
  try {
    row = await deps.store.updateAnalysis(row.id, { workflowRunId });
    const s = row.stages as { change: ChangeResult; impact: ImpactResult; bugdna: { matches: Match[] }; selection: SelectedTest[]; policy: Policy };
    const cfgText = await withRetry(() => deps.gh.getFileText(repo, ".releaseguard.yml", repo.defaultBranch));
    const cfg = cfgText ? parseConfig(cfgText) : null;
    if (!cfg?.ok) return await markIncomplete(deps, repo, row, "The .releaseguard.yml changed or became invalid while tests were running.");

    const xml = await withRetry(() => deps.gh.downloadArtifactFile(repo, workflowRunId, ARTIFACT, cfg.config.junitPath));
    if (!xml) return await markIncomplete(deps, repo, row, `No ${ARTIFACT} artifact with ${cfg.config.junitPath} was uploaded by the workflow run.`);
    let results;
    try { results = parseJUnit(xml, s.selection); } catch (e) { return await markIncomplete(deps, repo, row, (e as Error).message); }

    const verdict = assess({ change: { ...s.change, parsed: [], tokens: [] }, impact: s.impact, matches: s.bugdna.matches, selection: s.selection, run: { results }, policy: s.policy });
    const decided = await deps.store.transitionAnalysis(row.id, ["testing"], { state: verdict.decision === "INCOMPLETE" ? "incomplete" : "decided", decision: verdict.decision, risk: verdict.risk, stages: { ...row.stages, results, verdict }, decidedAt: deps.now() });
    if (!decided) return (await deps.store.getAnalysis(row.id)) ?? row; // superseded or expired meanwhile
    if (decided.checkRunId) {
      try {
        const out = checkRunOutput(decided, deps.appUrl);
        await withRetry(() => deps.gh.updateCheckRun(repo, decided.checkRunId!, { ...out, status: "completed", detailsUrl: `${deps.appUrl}/app/analyses/${decided.id}` }));
      } catch (e) {
        return await deps.store.updateAnalysis(decided.id, { error: `check run update failed: ${(e as Error).message}` });
      }
    }
    return decided;
  } catch (e) {
    return await markIncomplete(deps, repo, row, `Deciding failed: ${(e as Error).message}`);
  }
}
