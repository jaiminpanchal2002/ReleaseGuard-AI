import type { Decision, Defect } from "@/lib/engine/types";

export interface RepoRef { id: number; installationId: number; fullName: string; defaultBranch: string }
export interface PrFile { filename: string; status: string; patch?: string }
/** fromFork: the head branch lives in another repository (or a deleted fork). */
export interface PrInfo { headSha: string; headRef: string; baseRef: string; title: string; fromFork: boolean }
export type AnalysisState = "analysing" | "testing" | "decided" | "incomplete" | "superseded";
export interface AnalysisRow {
  id: string; repoId: number; prNumber: number; headSha: string; title: string; trigger: "webhook" | "manual"; state: AnalysisState;
  stages: Record<string, unknown>; decision: Decision | null; risk: number | null; checkRunId: number | null; workflowRunId: number | null;
  error: string | null; createdAt: Date; decidedAt: Date | null;
}
export interface CheckOutput { conclusion?: string; title: string; summary: string; status: "in_progress" | "completed"; detailsUrl: string }

export interface GitHubPort {
  getPr(repo: RepoRef, prNumber: number): Promise<PrInfo>;
  getPrFiles(repo: RepoRef, prNumber: number): Promise<PrFile[]>;
  getFileText(repo: RepoRef, path: string, ref: string): Promise<string | null>;
  createCheckRun(repo: RepoRef, headSha: string, out: CheckOutput): Promise<number>;
  updateCheckRun(repo: RepoRef, checkRunId: number, out: CheckOutput): Promise<void>;
  dispatchWorkflow(repo: RepoRef, ref: string, inputs: { analysis_id: string; head_sha: string; tests: string }): Promise<void>;
  downloadArtifactFile(repo: RepoRef, runId: number, artifactName: string, fileName: string): Promise<string | null>;
}

export interface StorePort {
  findAnalysis(repoId: number, prNumber: number, headSha: string): Promise<AnalysisRow | null>;
  getAnalysis(id: string): Promise<AnalysisRow | null>;
  insertAnalysis(row: Omit<AnalysisRow, "id" | "createdAt" | "decidedAt">): Promise<AnalysisRow>;
  updateAnalysis(id: string, patch: Partial<AnalysisRow>): Promise<AnalysisRow>;
  supersedeOthers(repoId: number, prNumber: number, keepId: string): Promise<void>;
  /** Rows in analysing or testing created before olderThan. */
  listStale(olderThan: Date): Promise<AnalysisRow[]>;
  /** Atomic compare-and-set on state: applies patch only if current state is in `from`, else returns null. */
  transitionAnalysis(id: string, from: AnalysisState[], patch: Partial<AnalysisRow>): Promise<AnalysisRow | null>;
  verifiedDefects(repoId: number): Promise<Defect[]>;
  repoById(repoId: number): Promise<RepoRef | null>;
}

export interface Deps { gh: GitHubPort; store: StorePort; appUrl: string; now: () => Date }

export const CHECK_NAME = "ReleaseGuard";
export const CONFIG_FILE = ".releaseguard.yml";
export const WORKFLOW_FILE = ".github/workflows/releaseguard.yml";
export const ARTIFACT = "releaseguard-results";
export const RESULTS_TIMEOUT_MS = 30 * 60 * 1000;
