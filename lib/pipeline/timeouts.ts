import { markIncomplete } from "./phase-a";
import { RESULTS_TIMEOUT_MS, type Deps } from "./ports";

/** Expires rows stuck in analysing or testing for longer than the results timeout. One failing row does not stop the sweep. */
export async function expireStaleAnalyses(deps: Deps): Promise<number> {
  const stale = await deps.store.listStale(new Date(deps.now().getTime() - RESULTS_TIMEOUT_MS));
  let n = 0;
  for (const row of stale) {
    try {
      const repo = await deps.store.repoById(row.repoId);
      if (!repo) continue;
      const reason = row.state === "testing" ? "No test results received within 30 minutes." : "The analysis did not finish within 30 minutes.";
      const done = await markIncomplete(deps, repo, row, reason);
      if (done.state === "incomplete" && done.decidedAt) n++;
    } catch (e) {
      console.error("ReleaseGuard could not expire analysis", row.id, e);
    }
  }
  return n;
}
