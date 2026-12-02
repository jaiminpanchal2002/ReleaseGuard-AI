import JSZip from "jszip";
import { githubApp } from "./app";
import { CHECK_NAME, WORKFLOW_FILE, type GitHubPort, type RepoRef } from "@/lib/pipeline/ports";

const split = (repo: RepoRef) => { const [owner, name] = repo.fullName.split("/"); return { owner, repo: name }; };
const kit = (repo: RepoRef) => githubApp().getInstallationOctokit(repo.installationId);
const isNotFound = (e: unknown) => (e as { status?: number }).status === 404;

export async function extractFromZip(zip: ArrayBuffer, fileName: string): Promise<string | null> {
  const archive = await JSZip.loadAsync(zip);
  const base = fileName.split("/").pop()!;
  const entry = archive.file(fileName) ?? Object.values(archive.files).find((f) => !f.dir && f.name.split("/").pop() === base);
  return entry ? entry.async("string") : null;
}

export const githubPort: GitHubPort = {
  async getPr(repo, prNumber) {
    const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/pulls/{pull_number}", { ...split(repo), pull_number: prNumber });
    return { headSha: data.head.sha, headRef: data.head.ref, baseRef: data.base.ref, title: data.title, fromFork: data.head.repo?.full_name !== data.base.repo.full_name };
  },
  async getPrFiles(repo, prNumber) {
    const o = await kit(repo);
    const files = [];
    for (let page = 1; ; page++) {
      const { data } = await o.request("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", { ...split(repo), pull_number: prNumber, per_page: 100, page });
      files.push(...data);
      if (data.length < 100) break;
    }
    if (files.length >= 3000) throw new Error("Pull request has 3000 or more changed files; too large to analyse safely"); // GitHub caps PR files at 3000
    return files.map((f) => ({ filename: f.filename, status: f.status, patch: f.patch }));
  },
  async getFileText(repo, path, ref) {
    try {
      const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/contents/{path}", { ...split(repo), path, ref });
      if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
      return Buffer.from(data.content, "base64").toString("utf8");
    } catch (e) { if (isNotFound(e)) return null; throw e; }
  },
  async createCheckRun(repo, headSha, out) {
    const { data } = await (await kit(repo)).request("POST /repos/{owner}/{repo}/check-runs", { ...split(repo), name: CHECK_NAME, head_sha: headSha, status: out.status, details_url: out.detailsUrl, output: { title: out.title, summary: out.summary } });
    return Number(data.id);
  },
  async updateCheckRun(repo, checkRunId, out) {
    await (await kit(repo)).request("PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}", {
      ...split(repo), check_run_id: checkRunId, status: out.status, details_url: out.detailsUrl, output: { title: out.title, summary: out.summary },
      ...(out.status === "completed" ? { conclusion: out.conclusion as "success", completed_at: new Date().toISOString() } : {}),
    });
  },
  async dispatchWorkflow(repo, ref, inputs) {
    await (await kit(repo)).request("POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches", { ...split(repo), workflow_id: WORKFLOW_FILE.split("/").pop()!, ref, inputs });
  },
  async downloadArtifactFile(repo, runId, artifactName, fileName) {
    const o = await kit(repo);
    const { data } = await o.request("GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts", { ...split(repo), run_id: runId });
    const art = data.artifacts.find((a) => a.name === artifactName && !a.expired);
    if (!art) return null;
    const zip = await o.request("GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}", { ...split(repo), artifact_id: art.id, archive_format: "zip" });
    return extractFromZip(zip.data as ArrayBuffer, fileName);
  },
};

export async function defaultBranchOf(installationId: number, fullName: string): Promise<string> {
  const [owner, repo] = fullName.split("/");
  const { data } = await (await githubApp().getInstallationOctokit(installationId)).request("GET /repos/{owner}/{repo}", { owner, repo });
  return data.default_branch;
}

export async function listRepoPaths(repo: RepoRef): Promise<string[]> {
  const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", { ...split(repo), tree_sha: repo.defaultBranch, recursive: "1" });
  return data.tree.filter((t) => t.type === "blob" && t.path).map((t) => t.path!).slice(0, 5000);
}

export async function openSetupPr(repo: RepoRef, files: Record<string, string>): Promise<string> {
  const o = await kit(repo);
  const r = split(repo);
  const { data: base } = await o.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { ...r, ref: `heads/${repo.defaultBranch}` });
  const branch = `releaseguard-setup-${Date.now()}`;
  await o.request("POST /repos/{owner}/{repo}/git/refs", { ...r, ref: `refs/heads/${branch}`, sha: base.object.sha });
  for (const [path, content] of Object.entries(files)) {
    await o.request("PUT /repos/{owner}/{repo}/contents/{path}", { ...r, path, branch, message: `Add ${path} for ReleaseGuard`, content: Buffer.from(content).toString("base64") });
  }
  const { data: pr } = await o.request("POST /repos/{owner}/{repo}/pulls", {
    ...r, head: branch, base: repo.defaultBranch, title: "Set up ReleaseGuard",
    body: `Adds \`.releaseguard.yml\` and \`${WORKFLOW_FILE}\`.\n\nReview the module paths and mark smoke/critical tests before merging. ReleaseGuard reads the config from \`${repo.defaultBranch}\` once this is merged.`,
  });
  return pr.html_url;
}

export async function listClosedBugIssues(repo: RepoRef) {
  const o = await kit(repo);
  const issues = [];
  for (let page = 1; page <= 20; page++) { // the issues endpoint also returns PRs, so allow headroom over the 500 cap
    const { data } = await o.request("GET /repos/{owner}/{repo}/issues", { ...split(repo), state: "closed", labels: "bug", per_page: 100, page });
    issues.push(...data);
    if (data.length < 100) break;
  }
  return issues.filter((i) => !i.pull_request).slice(0, 500).map((i) => ({ number: i.number, title: i.title, body: i.body ?? "", labels: i.labels.map((l) => (typeof l === "string" ? l : l.name ?? "")) }));
}
