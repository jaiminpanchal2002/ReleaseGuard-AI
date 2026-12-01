import { markIncomplete } from "./phase-a";
import { RESULTS_TIMEOUT_MS, type Deps } from "./ports";

/** Expires rows stuck in analysing or testing for longer than the results timeout. */
export async function expireStaleAnalyses(deps: Deps): Promise<number> {
  const stale = await deps.store.listStale(new Date(deps.now().getTime() - RESULTS_TIMEOUT_MS));
  let n = 0;
  for (const row of stale) {
    const repo = await deps.store.repoById(row.repoId);
    if (!repo) continue;
    const done = await markIncomplete(deps, repo, row, "No test results received within 30 minutes.");
    if (done.state === "incomplete" && done.decidedAt) n++;
  }
  return n;
}
