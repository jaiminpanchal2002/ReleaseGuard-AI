import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { handleWebhook } from "@/lib/github/webhook";

const secret = "s3cret";
const sign = (body: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const env = () => {
  const seen = new Set<string>();
  return {
    secret,
    recordDelivery: vi.fn(async (id: string) => (seen.has(id) ? false : (seen.add(id), true))),
    forgetDelivery: vi.fn(async (id: string) => { seen.delete(id); }),
    onPullRequest: vi.fn(async () => {}), onWorkflowRun: vi.fn(async () => {}), onInstallation: vi.fn(async () => {}),
  };
};
const pr = JSON.stringify({ action: "opened", number: 7, repository: { id: 42, full_name: "acme/shop" }, pull_request: { base: { ref: "main" }, head: { repo: { full_name: "acme/shop" } } } });

describe("handleWebhook", () => {
  it("rejects a bad signature", async () => {
    const e = env();
    expect((await handleWebhook({ event: "pull_request", deliveryId: "1", signature: "sha256=bad", body: pr }, e)).status).toBe(401);
    expect(e.onPullRequest).not.toHaveBeenCalled();
  });
  it("routes a signed pull_request event once, and ignores the duplicate delivery", async () => {
    const e = env();
    await handleWebhook({ event: "pull_request", deliveryId: "1", signature: sign(pr), body: pr }, e);
    const again = await handleWebhook({ event: "pull_request", deliveryId: "1", signature: sign(pr), body: pr }, e);
    expect(e.onPullRequest).toHaveBeenCalledTimes(1);
    expect(again.body).toBe("duplicate");
  });
  it("passes fromFork: false for a same-repo PR and true for a fork or deleted fork", async () => {
    const e = env();
    await handleWebhook({ event: "pull_request", deliveryId: "f1", signature: sign(pr), body: pr }, e);
    const fork = JSON.stringify({ action: "opened", number: 8, repository: { id: 42, full_name: "acme/shop" }, pull_request: { base: { ref: "main" }, head: { repo: { full_name: "mallory/shop", fork: true } } } });
    await handleWebhook({ event: "pull_request", deliveryId: "f2", signature: sign(fork), body: fork }, e);
    const gone = JSON.stringify({ action: "opened", number: 9, repository: { id: 42, full_name: "acme/shop" }, pull_request: { base: { ref: "main" }, head: { repo: null } } });
    await handleWebhook({ event: "pull_request", deliveryId: "f3", signature: sign(gone), body: gone }, e);
    expect(e.onPullRequest.mock.calls.map((c) => (c as unknown as [{ fromFork: boolean }])[0].fromFork)).toEqual([false, true, true]);
  });
  it("forgets the delivery when handling throws, so a redelivery is processed", async () => {
    const e = env();
    e.onPullRequest.mockRejectedValueOnce(new Error("boom"));
    const input = { event: "pull_request", deliveryId: "9", signature: sign(pr), body: pr };
    await expect(handleWebhook(input, e)).rejects.toThrow("boom");
    expect(e.forgetDelivery).toHaveBeenCalledWith("9");
    const again = await handleWebhook(input, e);
    expect(again.body).toBe("ok");
    expect(e.onPullRequest).toHaveBeenCalledTimes(2);
  });
  it("ignores closed pull requests and unrelated workflows", async () => {
    const e = env();
    const closed = JSON.stringify({ action: "closed", number: 7, repository: { id: 42, full_name: "acme/shop" }, pull_request: {} });
    await handleWebhook({ event: "pull_request", deliveryId: "2", signature: sign(closed), body: closed }, e);
    const run = JSON.stringify({ action: "completed", repository: { id: 42, full_name: "acme/shop" }, workflow_run: { id: 1, name: "CI", display_title: "CI", path: ".github/workflows/ci.yml", conclusion: "success" } });
    await handleWebhook({ event: "workflow_run", deliveryId: "3", signature: sign(run), body: run }, e);
    expect(e.onPullRequest).not.toHaveBeenCalled();
    expect(e.onWorkflowRun).not.toHaveBeenCalled();
  });
  const rgRun = (event: string) => JSON.stringify({ action: "completed", repository: { id: 42, full_name: "acme/shop" }, workflow_run: { id: 55, name: "ReleaseGuard", display_title: "releaseguard-3f1c2d4e-0000-4000-8000-000000000000", path: ".github/workflows/releaseguard.yml", conclusion: "failure", event, head_branch: "main", created_at: "2026-12-01T10:00:00Z" } });
  it("extracts the analysis id, head branch and creation time from a ReleaseGuard run", async () => {
    const e = env();
    const run = rgRun("workflow_dispatch");
    await handleWebhook({ event: "workflow_run", deliveryId: "4", signature: sign(run), body: run }, e);
    expect(e.onWorkflowRun).toHaveBeenCalledWith({ repoId: 42, fullName: "acme/shop", analysisId: "3f1c2d4e-0000-4000-8000-000000000000", workflowRunId: 55, conclusion: "failure", headBranch: "main", runCreatedAt: new Date("2026-12-01T10:00:00Z") });
  });
  it("ignores a run of the same workflow file triggered by a pull_request event", async () => {
    const e = env();
    const run = rgRun("pull_request");
    const res = await handleWebhook({ event: "workflow_run", deliveryId: "5", signature: sign(run), body: run }, e);
    expect(res.status).toBe(200);
    expect(e.onWorkflowRun).not.toHaveBeenCalled();
  });
});
