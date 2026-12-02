import { verify } from "@octokit/webhooks-methods";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

export interface WebhookEnv {
  secret: string;
  recordDelivery(id: string, event: string): Promise<boolean>;
  forgetDelivery(id: string): Promise<unknown>;
  onPullRequest(e: { repoId: number; fullName: string; prNumber: number; baseRef: string; fromFork: boolean }): Promise<void>;
  onWorkflowRun(e: { repoId: number; fullName: string; analysisId: string; workflowRunId: number; conclusion: string | null; headBranch: string | null; runCreatedAt?: Date }): Promise<void>;
  onInstallation(e: { action: string; payload: Record<string, unknown> }): Promise<void>;
}

const RUN_NAME = /^releaseguard-([0-9a-f-]{36})$/;

export async function handleWebhook(input: { event: string; deliveryId: string; signature: string; body: string }, env: WebhookEnv) {
  if (!input.signature || !(await verify(env.secret, input.body, input.signature))) return { status: 401, body: "bad signature" };
  if (!(await env.recordDelivery(input.deliveryId, input.event))) return { status: 200, body: "duplicate" };
  try {
    const p = JSON.parse(input.body);
    if (input.event === "pull_request" && ["opened", "synchronize", "reopened"].includes(p.action)) {
      // Compare names, not head.repo.fork (a repo that is itself a fork has fork=true on same-repo PRs). A missing head repo (deleted fork) counts as a fork.
      const fromFork = p.pull_request.head?.repo?.full_name !== p.repository.full_name;
      await env.onPullRequest({ repoId: p.repository.id, fullName: p.repository.full_name, prNumber: p.number, baseRef: p.pull_request.base.ref, fromFork });
    } else if (input.event === "workflow_run" && p.action === "completed" && p.workflow_run.path === WORKFLOW_FILE && p.workflow_run.event === "workflow_dispatch") {
      // Only runs ReleaseGuard dispatched: a pull_request-triggered run of the same file (PR code) is ignored.
      const wr = p.workflow_run;
      const m = RUN_NAME.exec(wr.display_title ?? wr.name ?? "");
      if (m) {
        await env.onWorkflowRun({
          repoId: p.repository.id, fullName: p.repository.full_name, analysisId: m[1], workflowRunId: wr.id, conclusion: wr.conclusion,
          headBranch: wr.head_branch ?? null, runCreatedAt: wr.created_at ? new Date(wr.created_at) : undefined,
        });
      }
    } else if (input.event === "installation" || input.event === "installation_repositories") {
      await env.onInstallation({ action: p.action, payload: p });
    }
  } catch (err) {
    await env.forgetDelivery(input.deliveryId); // let GitHub's redelivery be processed instead of answered "duplicate"
    throw err;
  }
  return { status: 200, body: "ok" };
}
