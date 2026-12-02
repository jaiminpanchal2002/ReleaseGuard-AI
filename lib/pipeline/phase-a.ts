import { analyzeChange } from "@/lib/engine/changeiq";
import { impactOf } from "@/lib/engine/impact";
import { retrieve } from "@/lib/engine/bugdna";
import { selectTests } from "@/lib/engine/testpilot";
import { parseConfig } from "@/lib/config/schema";
import { checkRunOutput } from "@/lib/github/checks";
import { withRetry } from "./retry";
import { CONFIG_FILE, CHECK_NAME, WORKFLOW_FILE, type AnalysisRow, type Deps, type PrFile, type RepoRef } from "./ports";

export function diffFromFiles(files: PrFile[]): string {
  return files.filter((f) => f.patch).map((f) => `diff --git a/${f.filename} b/${f.filename}\n--- a/${f.filename}\n+++ b/${f.filename}\n${f.patch}\n`).join("");
}

/** Maps items with at most `limit` calls in flight; results keep input order. Rejects on the first failure. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Conditional: only an analysing/testing row can become incomplete. Never throws because of the check-run update. */
export async function markIncomplete(deps: Deps, repo: RepoRef, row: AnalysisRow, error: string, opts: { needsSetup?: boolean } = {}): Promise<AnalysisRow> {
  const done = await deps.store.transitionAnalysis(row.id, ["analysing", "testing"], { state: "incomplete", decision: "INCOMPLETE", error, decidedAt: deps.now() });
  if (!done) return (await deps.store.getAnalysis(row.id)) ?? row; // already decided or superseded: leave it and its check alone
  if (done.checkRunId) {
    try {
      const setupUrl = opts.needsSetup ? `${deps.appUrl}/app/repos/${repo.id}` : undefined;
      const out = checkRunOutput(done, deps.appUrl, setupUrl);
      await withRetry(() => deps.gh.updateCheckRun(repo, done.checkRunId!, { ...out, status: "completed", detailsUrl: setupUrl ?? `${deps.appUrl}/app/analyses/${done.id}` }));
    } catch (e) {
      return await deps.store.updateAnalysis(done.id, { error: `${error}; check run update failed: ${(e as Error).message}` });
    }
  }
  return done;
}

export const FORK_MESSAGE = "Fork pull request: a maintainer must start this analysis from ReleaseGuard.";

/** fromFork: hint from the webhook payload; the PR read from GitHub is also checked, and either one marks a fork. */
export async function startAnalysis(deps: Deps, { repo, prNumber, trigger, fromFork }: { repo: RepoRef; prNumber: number; trigger: "webhook" | "manual"; fromFork?: boolean }): Promise<AnalysisRow> {
  const pr = await withRetry(() => deps.gh.getPr(repo, prNumber));
  const isFork = pr.fromFork || fromFork === true;
  const existing = await deps.store.findAnalysis(repo.id, prNumber, pr.headSha);
  if (existing && (existing.state === "analysing" || existing.state === "testing")) return existing; // duplicate event
  if (existing && (existing.state === "decided" || existing.state === "incomplete") && trigger === "webhook") return existing;

  let row: AnalysisRow;
  if (existing) {
    // Manual re-run, or a commit returning after being superseded: reuse the row (unique key repo+pr+sha).
    row = await deps.store.updateAnalysis(existing.id, { state: "analysing", title: pr.title, trigger, stages: {}, decision: null, risk: null, error: null, checkRunId: null, workflowRunId: null, decidedAt: null, createdAt: deps.now() });
  } else {
    row = await deps.store.insertAnalysis({ repoId: repo.id, prNumber, headSha: pr.headSha, title: pr.title, trigger, state: "analysing", stages: {}, decision: null, risk: null, checkRunId: null, workflowRunId: null, error: null });
  }
  await deps.store.supersedeOthers(repo.id, prNumber, row.id);
  const detailsUrl = `${deps.appUrl}/app/analyses/${row.id}`;

  try {
    const checkRunId = await withRetry(() => deps.gh.createCheckRun(repo, pr.headSha, { status: "in_progress", title: `${CHECK_NAME}: analysing`, summary: "Reading the change and selecting tests.", detailsUrl }));
    row = await deps.store.updateAnalysis(row.id, { checkRunId });
    // Never run code from a fork just because it opened a PR: a maintainer starts it manually.
    if (trigger === "webhook" && isFork) return await markIncomplete(deps, repo, row, FORK_MESSAGE);

    // Config always comes from the default branch so a PR cannot change its own gate.
    const configText = await withRetry(() => deps.gh.getFileText(repo, CONFIG_FILE, repo.defaultBranch));
    if (!configText) return await markIncomplete(deps, repo, row, `No .releaseguard.yml on ${repo.defaultBranch}. Open the setup page to add one.`, { needsSetup: true });
    const parsed = parseConfig(configText);
    if (!parsed.ok) return await markIncomplete(deps, repo, row, `Invalid .releaseguard.yml: ${parsed.errors.join("; ")}`, { needsSetup: true });
    const cfg = parsed.config;
    if (!(await withRetry(() => deps.gh.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch)))) return await markIncomplete(deps, repo, row, `could not start tests: ${WORKFLOW_FILE} is missing on ${repo.defaultBranch}.`, { needsSetup: true });

    const files = await withRetry(() => deps.gh.getPrFiles(repo, prNumber));
    if (!files.length) return await markIncomplete(deps, repo, row, "The pull request has no changed files to analyse.");
    const diff = diffFromFiles(files);
    const unpatched = files.filter((f) => !f.patch).map((f) => f.filename);
    const baseFiles = files.filter((x) => x.patch && x.status !== "added").slice(0, 30).map((f) => f.filename);
    const texts = await mapLimit(baseFiles, 5, (p) => withRetry(() => deps.gh.getFileText(repo, p, pr.baseRef)));
    const sources = new Map<string, string | null>(baseFiles.map((p, i) => [p, texts[i]]));
    const change = diff ? analyzeChange(diff, (p) => sources.get(p) ?? null) : { parsed: [], files: [], functions: [], signals: [], tokens: [] }; // parseDiff rejects an empty diff
    // Impact covers every changed file, including binary/oversized ones that have no patch.
    const impact = impactOf(files.map((f) => f.filename), cfg.moduleMap);
    const { matches, unverifiedSkipped } = retrieve({ tokens: change.tokens, impact, defects: await deps.store.verifiedDefects(repo.id) });
    const selection = selectTests(impact, matches, cfg.tests);
    const selected = selection.filter((t) => t.selected);
    const stages = { change: { files: change.files, functions: change.functions, signals: change.signals }, impact, bugdna: { matches, unverifiedSkipped }, selection, policy: cfg.policy, tokens: change.tokens, unpatched };
    row = await deps.store.updateAnalysis(row.id, { stages });
    if (!selected.length) return await markIncomplete(deps, repo, row, "No registered tests cover this change. Add tests for the impacted modules to .releaseguard.yml.");

    // Move to testing before dispatching so a fast workflow run cannot arrive while still "analysing".
    const testing = await deps.store.transitionAnalysis(row.id, ["analysing"], { state: "testing" });
    if (!testing) return (await deps.store.getAnalysis(row.id)) ?? row; // superseded meanwhile: do not revive
    row = testing;
    try {
      await withRetry(() => deps.gh.dispatchWorkflow(repo, repo.defaultBranch, { analysis_id: row.id, head_sha: pr.headSha, tests: selected.map((t) => t.file).join(" ") }));
    } catch (e) {
      return await markIncomplete(deps, repo, row, `could not start tests: ${(e as Error).message}`);
    }
    try {
      await withRetry(() => deps.gh.updateCheckRun(repo, checkRunId, { status: "in_progress", title: `${CHECK_NAME}: running ${selected.length} tests`, summary: selected.map((t) => `- \`${t.file}\` (${t.reasons.join(", ")})`).join("\n"), detailsUrl }));
    } catch { /* cosmetic progress update; tests are already running */ }
    return (await deps.store.getAnalysis(row.id)) ?? row;
  } catch (e) {
    return await markIncomplete(deps, repo, row, `Analysis failed: ${(e as Error).message}`);
  }
}
