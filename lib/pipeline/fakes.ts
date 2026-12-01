import { randomUUID } from "node:crypto";
import type { AnalysisRow, AnalysisState, CheckOutput, GitHubPort, PrFile, PrInfo, RepoRef, StorePort } from "./ports";
import type { Defect } from "@/lib/engine/types";

export class FakeGitHub implements GitHubPort {
  files = new Map<string, string>(); // `${ref}:${path}` -> text
  pr: PrInfo = { headSha: "abc1234", headRef: "feature", baseRef: "main", title: "Test PR", fromFork: false };
  prFiles: PrFile[] = [];
  checks: { id: number; out: CheckOutput }[] = [];
  dispatched: { ref: string; inputs: Record<string, string> }[] = [];
  artifact: string | null = null;
  failDispatch = false;
  async getPr() { return this.pr; }
  async getPrFiles() { return this.prFiles; }
  async getFileText(_r: RepoRef, path: string, ref: string) { return this.files.get(`${ref}:${path}`) ?? null; }
  async createCheckRun(_r: RepoRef, _sha: string, out: CheckOutput) { const id = this.checks.length + 1; this.checks.push({ id, out }); return id; }
  async updateCheckRun(_r: RepoRef, id: number, out: CheckOutput) { this.checks.push({ id, out }); }
  async dispatchWorkflow(_r: RepoRef, ref: string, inputs: Record<string, string>) { if (this.failDispatch) throw new Error("workflow not found"); this.dispatched.push({ ref, inputs }); }
  async downloadArtifactFile() { return this.artifact; }
}

export class FakeStore implements StorePort {
  rows = new Map<string, AnalysisRow>();
  defects: Defect[] = [];
  repo: RepoRef = { id: 1, installationId: 9, fullName: "acme/shop", defaultBranch: "main" };
  async findAnalysis(repoId: number, prNumber: number, headSha: string) { return [...this.rows.values()].find((r) => r.repoId === repoId && r.prNumber === prNumber && r.headSha === headSha) ?? null; }
  async getAnalysis(id: string) { return this.rows.get(id) ?? null; }
  async insertAnalysis(row: Omit<AnalysisRow, "id" | "createdAt" | "decidedAt">) { const r = { ...row, id: randomUUID(), createdAt: new Date(), decidedAt: null }; this.rows.set(r.id, r); return r; }
  async updateAnalysis(id: string, patch: Partial<AnalysisRow>) { const r = { ...this.rows.get(id)!, ...patch }; this.rows.set(id, r); return r; }
  async supersedeOthers(repoId: number, prNumber: number, keepId: string) { for (const r of this.rows.values()) if (r.repoId === repoId && r.prNumber === prNumber && r.id !== keepId && (r.state === "analysing" || r.state === "testing")) r.state = "superseded"; }
  async listStale(olderThan: Date) { return [...this.rows.values()].filter((r) => (r.state === "testing" || r.state === "analysing") && r.createdAt < olderThan); }
  async transitionAnalysis(id: string, from: AnalysisState[], patch: Partial<AnalysisRow>) { const cur = this.rows.get(id); if (!cur || !from.includes(cur.state)) return null; const r = { ...cur, ...patch }; this.rows.set(id, r); return r; }
  async verifiedDefects() { return this.defects.filter((d) => d.verified); }
  async repoById() { return this.repo; }
}
