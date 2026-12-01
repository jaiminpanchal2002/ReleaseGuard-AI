import { pgTable, serial, integer, bigint, text, timestamp, jsonb, uuid, primaryKey, uniqueIndex, boolean } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  githubId: bigint("github_id", { mode: "number" }).notNull().unique(),
  login: text("login").notNull(), name: text("name"), avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const installations = pgTable("installations", {
  id: serial("id").primaryKey(),
  githubInstallationId: bigint("github_installation_id", { mode: "number" }).notNull().unique(),
  accountLogin: text("account_login").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const userInstallations = pgTable("user_installations", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  installationId: integer("installation_id").notNull().references(() => installations.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.installationId] })]);
export const repos = pgTable("repos", {
  id: serial("id").primaryKey(),
  installationId: integer("installation_id").notNull().references(() => installations.id, { onDelete: "cascade" }),
  githubRepoId: bigint("github_repo_id", { mode: "number" }).notNull().unique(),
  fullName: text("full_name").notNull(), defaultBranch: text("default_branch").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
// Repos GitHub says a user can see (refreshed at sign-in); every dashboard read is scoped through this.
export const userRepos = pgTable("user_repos", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.repoId] })]);
export const analyses = pgTable("analyses", {
  id: uuid("id").defaultRandom().primaryKey(),
  repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
  prNumber: integer("pr_number").notNull(), headSha: text("head_sha").notNull(), title: text("title").notNull(),
  trigger: text("trigger").$type<"webhook" | "manual">().notNull(),
  state: text("state").$type<"analysing" | "testing" | "decided" | "incomplete" | "superseded">().notNull(),
  stages: jsonb("stages").$type<Record<string, unknown>>().notNull().default({}),
  decision: text("decision").$type<"GO" | "REVIEW" | "NO_GO" | "INCOMPLETE">(),
  risk: integer("risk"), checkRunId: bigint("check_run_id", { mode: "number" }), workflowRunId: bigint("workflow_run_id", { mode: "number" }),
  error: text("error"), createdAt: timestamp("created_at").defaultNow().notNull(), decidedAt: timestamp("decided_at"),
}, (t) => [uniqueIndex("analyses_repo_pr_sha").on(t.repoId, t.prNumber, t.headSha)]);
export const defects = pgTable("defects", {
  id: serial("id").primaryKey(),
  repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
  source: text("source").$type<"github_issue" | "upload">().notNull(), externalRef: text("external_ref"),
  title: text("title").notNull(), description: text("description").notNull().default(""),
  module: text("module").notNull(), severity: text("severity").$type<"critical" | "high" | "medium" | "low">().notNull(),
  tests: text("tests").array().notNull().default([]),
  verified: boolean("verified").notNull().default(false), verifiedBy: text("verified_by"), verifiedAt: timestamp("verified_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("defects_repo_ref").on(t.repoId, t.externalRef)]);
export const webhookDeliveries = pgTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(), event: text("event").notNull(), receivedAt: timestamp("received_at").defaultNow().notNull(),
});
