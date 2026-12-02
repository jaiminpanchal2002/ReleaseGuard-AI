import { and, desc, eq, inArray, lt, ne, or } from "drizzle-orm";
import { db } from "./client";
import { analyses, defects, installations, repos, userInstallations, userRepos, users, webhookDeliveries } from "./schema";
import type { AnalysisRow, AnalysisState, RepoRef, StorePort } from "@/lib/pipeline/ports";
import type { Defect } from "@/lib/engine/types";

type RepoRow = typeof repos.$inferSelect & { githubInstallationId: number };
const toRepoRef = (r: RepoRow): RepoRef => ({ id: r.id, installationId: r.githubInstallationId, fullName: r.fullName, defaultBranch: r.defaultBranch });
const repoSelect = { id: repos.id, installationId: repos.installationId, githubRepoId: repos.githubRepoId, fullName: repos.fullName, defaultBranch: repos.defaultBranch, updatedAt: repos.updatedAt, githubInstallationId: installations.githubInstallationId };
const toRow = (r: typeof analyses.$inferSelect): AnalysisRow => r as unknown as AnalysisRow;

export async function upsertUser(gh: { id: number; login: string; name: string | null; avatar_url: string }): Promise<number> {
  const [u] = await db.insert(users).values({ githubId: gh.id, login: gh.login, name: gh.name, avatarUrl: gh.avatar_url })
    .onConflictDoUpdate({ target: users.githubId, set: { login: gh.login, name: gh.name, avatarUrl: gh.avatar_url } }).returning({ id: users.id });
  return u.id;
}

async function upsertInstallation(githubInstallationId: number, account: string): Promise<number> {
  const [i] = await db.insert(installations).values({ githubInstallationId, accountLogin: account })
    .onConflictDoUpdate({ target: installations.githubInstallationId, set: { accountLogin: account } }).returning({ id: installations.id });
  return i.id;
}

// Replaces the user's installation links with exactly what GitHub says they can access now.
export async function linkUserInstallations(userId: number, list: { id: number; account: string }[]) {
  await db.delete(userInstallations).where(eq(userInstallations.userId, userId));
  for (const inst of list) {
    const installationId = await upsertInstallation(inst.id, inst.account);
    await db.insert(userInstallations).values({ userId, installationId }).onConflictDoNothing();
  }
}

type RepoInput = { id: number; full_name: string; default_branch?: string };
// default_branch is only overwritten on conflict when the caller actually knows it (webhook payloads don't).
export const repoUpsertQuery = (installationId: number, r: RepoInput) =>
  db.insert(repos).values({ installationId, githubRepoId: r.id, fullName: r.full_name, defaultBranch: r.default_branch ?? "main" })
    .onConflictDoUpdate({
      target: repos.githubRepoId,
      set: { installationId, fullName: r.full_name, ...(r.default_branch ? { defaultBranch: r.default_branch } : {}), updatedAt: new Date() },
    });
export async function upsertInstallationRepos(githubInstallationId: number, account: string, list: RepoInput[]) {
  const installationId = await upsertInstallation(githubInstallationId, account);
  for (const r of list) await repoUpsertQuery(installationId, r);
}
// Replaces the user's repo links with exactly the repos GitHub says the user can see now.
// Call after upserting those repos, so every GitHub id resolves to a repos row.
export async function linkUserRepos(userId: number, githubRepoIds: number[]) {
  await db.delete(userRepos).where(eq(userRepos.userId, userId));
  if (!githubRepoIds.length) return;
  const rows = await db.select({ id: repos.id }).from(repos).where(inArray(repos.githubRepoId, githubRepoIds));
  if (rows.length) await db.insert(userRepos).values(rows.map((r) => ({ userId, repoId: r.id }))).onConflictDoNothing();
}
export const removeInstallation =(githubInstallationId: number) => db.delete(installations).where(eq(installations.githubInstallationId, githubInstallationId));
export const removeRepos = (ids: number[]) => (ids.length ? db.delete(repos).where(inArray(repos.githubRepoId, ids)) : Promise.resolve());

const repoJoin = () => db.select(repoSelect).from(repos).innerJoin(installations, eq(repos.installationId, installations.id));
// Webhooks identify the repo by GitHub's numeric id: names can be reused after a rename, transfer or delete.
export async function repoByGithubId(githubRepoId: number): Promise<RepoRef | null> {
  const [r] = await repoJoin().where(eq(repos.githubRepoId, githubRepoId));
  return r ? toRepoRef(r) : null;
}

// --- user-scoped reads (every dashboard query goes through these) ---
// Per-repo access: a user sees only repos GitHub listed for them at sign-in, not every repo of their installations.
const userRepoIds = (userId: number) => db.select({ id: userRepos.repoId }).from(userRepos).where(eq(userRepos.userId, userId));
const userRepoFilter = (userId: number) => inArray(repos.id, userRepoIds(userId));
export const reposForUser = (userId: number) => repoJoin().where(userRepoFilter(userId)).orderBy(repos.fullName);
export const repoForUserQuery = (userId: number, repoId: number) => repoJoin().where(and(eq(repos.id, repoId), userRepoFilter(userId)));
/** A repo the user can access, by owner/name (for pasted PR links). */
export async function repoForUserByName(userId: number, fullName: string) {
  const [r] = await repoJoin().where(and(eq(repos.fullName, fullName), userRepoFilter(userId)));
  return r ? toRepoRef(r) : null;
}
export async function repoForUser(userId: number, repoId: number) {
  const [r] = await repoForUserQuery(userId, repoId);
  return r ? toRepoRef(r) : null;
}
export const analysisForUserQuery = (userId: number, analysisId: string) =>
  db.select().from(analyses).where(and(eq(analyses.id, analysisId), inArray(analyses.repoId, userRepoIds(userId))));
export async function analysisForUser(userId: number, analysisId: string) {
  const [a] = await analysisForUserQuery(userId, analysisId);
  return a ? toRow(a) : null;
}
export const analysesForRepo = (repoId: number) => db.select().from(analyses).where(eq(analyses.repoId, repoId)).orderBy(desc(analyses.createdAt)).limit(50);
export const defectsForRepo = (repoId: number) => db.select().from(defects).where(eq(defects.repoId, repoId)).orderBy(desc(defects.createdAt));

export async function recordDelivery(deliveryId: string, event: string): Promise<boolean> {
  const r = await db.insert(webhookDeliveries).values({ deliveryId, event }).onConflictDoNothing().returning({ id: webhookDeliveries.deliveryId });
  return r.length > 0;
}

export const forgetDelivery = (deliveryId: string) => db.delete(webhookDeliveries).where(eq(webhookDeliveries.deliveryId, deliveryId));

export type NewDefect = Omit<typeof defects.$inferInsert, "id" | "repoId" | "createdAt" | "verified" | "verifiedBy" | "verifiedAt">;
export const insertDefects = (repoId: number, rows: NewDefect[]) =>
  rows.length ? db.insert(defects).values(rows.map((r) => ({ ...r, repoId }))).onConflictDoNothing() : Promise.resolve();
export const updateDefect = (repoId: number, defectId: number, patch: { module: string; severity: "critical" | "high" | "medium" | "low" }) =>
  db.update(defects).set(patch).where(and(eq(defects.id, defectId), eq(defects.repoId, repoId), eq(defects.verified, false)));
export const verifyDefect = (repoId: number, defectId: number, login: string) =>
  db.update(defects).set({ verified: true, verifiedBy: login, verifiedAt: new Date() }).where(and(eq(defects.id, defectId), eq(defects.repoId, repoId)));

// --- query builders used by dbStore (exported so their SQL shape is testable without a database) ---
// Persists every field in the patch (including createdAt/decidedAt); the id is never rewritten.
const toPatch = (patch: Partial<AnalysisRow>) => {
  const { id: _id, ...rest } = patch;
  return rest as Partial<typeof analyses.$inferInsert>;
};
export const transitionQuery = (id: string, from: AnalysisState[], patch: Partial<AnalysisRow>) =>
  db.update(analyses).set(toPatch(patch)).where(and(eq(analyses.id, id), inArray(analyses.state, from))).returning();
export const staleQuery = (olderThan: Date) =>
  db.select().from(analyses).where(and(inArray(analyses.state, ["analysing", "testing"]), lt(analyses.createdAt, olderThan)));

export const dbStore: StorePort = {
  async findAnalysis(repoId, prNumber, headSha) {
    const [a] = await db.select().from(analyses).where(and(eq(analyses.repoId, repoId), eq(analyses.prNumber, prNumber), eq(analyses.headSha, headSha)));
    return a ? toRow(a) : null;
  },
  async getAnalysis(id) { const [a] = await db.select().from(analyses).where(eq(analyses.id, id)); return a ? toRow(a) : null; },
  async insertAnalysis(row) {
    const [a] = await db.insert(analyses).values(row).returning();
    return toRow(a);
  },
  async updateAnalysis(id, patch) {
    const [a] = await db.update(analyses).set(toPatch(patch)).where(eq(analyses.id, id)).returning();
    if (!a) throw new Error(`Analysis ${id} not found`);
    return toRow(a);
  },
  async supersedeOthers(repoId, prNumber, keepId) {
    await db.update(analyses).set({ state: "superseded" }).where(and(eq(analyses.repoId, repoId), eq(analyses.prNumber, prNumber), ne(analyses.id, keepId), or(eq(analyses.state, "analysing"), eq(analyses.state, "testing"))));
  },
  async listStale(olderThan) { return (await staleQuery(olderThan)).map(toRow); },
  async transitionAnalysis(id, from, patch) {
    const [a] = await transitionQuery(id, from, patch);
    return a ? toRow(a) : null;
  },
  async verifiedDefects(repoId) {
    const rows = await db.select().from(defects).where(and(eq(defects.repoId, repoId), eq(defects.verified, true)));
    return rows.map((d): Defect => ({ id: d.externalRef ?? `DEF-${d.id}`, module: d.module, severity: d.severity, verified: true, title: d.title, description: d.description, tests: d.tests }));
  },
  async repoById(repoId) {
    const [r] = await repoJoin().where(eq(repos.id, repoId));
    return r ? toRepoRef(r) : null;
  },
};
