import { markIncomplete } from "./phase-a";
import { RESULTS_TIMEOUT_MS, type Deps } from "./ports";

export async function expireStaleAnalyses(deps: Deps): Promise<number> {
  const stale = await deps.store.listTesting(new Date(deps.now().getTime() - RESULTS_TIMEOUT_MS));
  for (const row of stale) {
    const repo = await deps.store.repoById(row.repoId);
    if (repo) await markIncomplete(deps, repo, row, "No test results received within 30 minutes.");
  }
  return stale.length;
}
