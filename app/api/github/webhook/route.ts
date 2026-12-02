import { after } from "next/server";
import { handleWebhook } from "@/lib/github/webhook";
import { defaultBranchOf } from "@/lib/github/client";
import { forgetDelivery, recordDelivery, removeInstallation, removeRepos, repoByGithubId, upsertInstallationRepos } from "@/lib/db/queries";
import { mapLimit } from "@/lib/pipeline/phase-a";
import { liveDeps as deps } from "@/lib/pipeline/live";
import { startAnalysis } from "@/lib/pipeline/phase-a";
import { finishAnalysis } from "@/lib/pipeline/phase-b";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";

export const runtime = "nodejs";
export const maxDuration = 60;
const logFailure = (e: unknown) => console.error("ReleaseGuard pipeline failed", e);

export async function POST(req: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return new Response("Webhook secret not configured", { status: 500 });
  const body = await req.text();
  const res = await handleWebhook(
    { event: req.headers.get("x-github-event") ?? "", deliveryId: req.headers.get("x-github-delivery") ?? "", signature: req.headers.get("x-hub-signature-256") ?? "", body },
    {
      secret,
      recordDelivery,
      forgetDelivery,
      async onPullRequest(e) {
        const repo = await repoByGithubId(e.repoId);
        if (!repo || e.baseRef !== repo.defaultBranch) return;
        after(() => startAnalysis(deps(), { repo, prNumber: e.prNumber, trigger: "webhook", fromFork: e.fromFork }).then(() => undefined).catch(logFailure)); // reply to GitHub within its 10 s limit
      },
      async onWorkflowRun(e) {
        const repo = await repoByGithubId(e.repoId);
        // finishAnalysis ignores runs whose head_branch is not the default branch (ReleaseGuard only dispatches there).
        if (repo) after(() => finishAnalysis(deps(), { repo, ...e }).then(() => undefined).catch(logFailure));
      },
      async onInstallation({ action, payload }) {
        const inst = payload.installation as { id: number; account: { login: string } };
        if (action === "deleted") return void (await removeInstallation(inst.id));
        const added = (payload.repositories ?? payload.repositories_added ?? []) as { id: number; full_name: string }[];
        const removed = (payload.repositories_removed ?? []) as { id: number }[];
        // Installation payloads omit default_branch, so ask GitHub (a failed lookup keeps the stored value, or "main" for a new repo).
        const branches = await mapLimit(added, 5, (r) => defaultBranchOf(inst.id, r.full_name).catch(() => undefined));
        await upsertInstallationRepos(inst.id, inst.account.login, added.map((r, i) => ({ id: r.id, full_name: r.full_name, default_branch: branches[i] })));
        await removeRepos(removed.map((r) => r.id));
      },
    },
  );
  // The Hobby cron only runs daily, so every verified delivery also sweeps stale analyses.
  if (res.status !== 401) after(() => expireStaleAnalyses(deps()).then(() => undefined).catch((e) => console.error("ReleaseGuard timeout sweep failed", e)));
  return new Response(res.body, { status: res.status });
}
