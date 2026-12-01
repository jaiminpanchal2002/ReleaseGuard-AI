import { analyzeChange } from "@/lib/engine/changeiq";
import { impactOf } from "@/lib/engine/impact";
import { retrieve } from "@/lib/engine/bugdna";
import { selectTests } from "@/lib/engine/testpilot";
import { parseConfig } from "@/lib/config/schema";
import { checkRunOutput } from "@/lib/github/checks";
import { CHECK_NAME, WORKFLOW_FILE, type AnalysisRow, type Deps, type PrFile, type RepoRef } from "./ports";

export function diffFromFiles(files: PrFile[]): string {
  return files.filter((f) => f.patch).map((f) => `diff --git a/${f.filename} b/${f.filename}\n--- a/${f.filename}\n+++ b/${f.filename}\n${f.patch}\n`).join("");
}

export async function markIncomplete(deps: Deps, repo: RepoRef, row: AnalysisRow, error: string): Promise<AnalysisRow> {
  const done = await deps.store.updateAnalysis(row.id, { state: "incomplete", decision: "INCOMPLETE", error, decidedAt: deps.now() });
  if (done.checkRunId) {
    const out = checkRunOutput(done, deps.appUrl);
    await deps.gh.updateCheckRun(repo, done.checkRunId, { ...out, status: "completed", detailsUrl: `${deps.appUrl}/app/analyses/${done.id}` });
  }
  return done;
}

export async function startAnalysis(deps: Deps, { repo, prNumber, trigger }: { repo: RepoRef; prNumber: number; trigger: "webhook" | "manual" }): Promise<AnalysisRow> {
  const pr = await deps.gh.getPr(repo, prNumber);
  const existing = await deps.store.findAnalysis(repo.id, prNumber, pr.headSha);
  if (existing && existing.state !== "superseded") return existing; // duplicate event for the same commit

  let row = await deps.store.insertAnalysis({ repoId: repo.id, prNumber, headSha: pr.headSha, title: pr.title, trigger, state: "analysing", stages: {}, decision: null, risk: null, checkRunId: null, workflowRunId: null, error: null });
  await deps.store.supersedeOthers(repo.id, prNumber, row.id);
  const detailsUrl = `${deps.appUrl}/app/analyses/${row.id}`;
  const checkRunId = await deps.gh.createCheckRun(repo, pr.headSha, { status: "in_progress", title: `${CHECK_NAME}: analysing`, summary: "Reading the change and selecting tests.", detailsUrl });
  row = await deps.store.updateAnalysis(row.id, { checkRunId });

  try {
    // Config always comes from the default branch so a PR cannot change its own gate.
    const configText = await deps.gh.getFileText(repo, ".releaseguard.yml", repo.defaultBranch);
    if (!configText) return await markIncomplete(deps, repo, row, `No .releaseguard.yml on ${repo.defaultBranch}. Open the setup page to add one.`);
    const parsed = parseConfig(configText);
    if (!parsed.ok) return await markIncomplete(deps, repo, row, `Invalid .releaseguard.yml: ${parsed.errors.join("; ")}`);
    const cfg = parsed.config;
    if (!(await deps.gh.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch))) return await markIncomplete(deps, repo, row, `could not start tests: ${WORKFLOW_FILE} is missing on ${repo.defaultBranch}.`);

    const files = await deps.gh.getPrFiles(repo, prNumber);
    const diff = diffFromFiles(files);
    if (!diff) return await markIncomplete(deps, repo, row, "The pull request has no text changes to analyse.");
    const sources = new Map<string, string | null>();
    for (const f of files.filter((x) => x.patch && x.status !== "added").slice(0, 30)) sources.set(f.filename, await deps.gh.getFileText(repo, f.filename, pr.baseRef));
    const change = analyzeChange(diff, (p) => sources.get(p) ?? null);
    const impact = impactOf(change.files.map((f) => f.path), cfg.moduleMap);
    const { matches, unverifiedSkipped } = retrieve({ tokens: change.tokens, impact, defects: await deps.store.verifiedDefects(repo.id) });
    const selection = selectTests(impact, matches, cfg.tests);
    const selected = selection.filter((t) => t.selected);
    const stages = { change: { files: change.files, functions: change.functions, signals: change.signals }, impact, bugdna: { matches, unverifiedSkipped }, selection, policy: cfg.policy, tokens: change.tokens };
    row = await deps.store.updateAnalysis(row.id, { stages });
    if (!selected.length) return await markIncomplete(deps, repo, row, "No registered tests cover this change. Add tests for the impacted modules to .releaseguard.yml.");

    try {
      await deps.gh.dispatchWorkflow(repo, pr.headRef, { analysis_id: row.id, head_sha: pr.headSha, tests: selected.map((t) => t.file).join(" ") });
    } catch (e) {
      return await markIncomplete(deps, repo, row, `could not start tests: ${(e as Error).message}`);
    }
    await deps.gh.updateCheckRun(repo, checkRunId, { status: "in_progress", title: `${CHECK_NAME}: running ${selected.length} tests`, summary: selected.map((t) => `- \`${t.file}\` (${t.reasons.join(", ")})`).join("\n"), detailsUrl });
    return await deps.store.updateAnalysis(row.id, { state: "testing" });
  } catch (e) {
    return await markIncomplete(deps, repo, row, `Analysis failed: ${(e as Error).message}`);
  }
}
