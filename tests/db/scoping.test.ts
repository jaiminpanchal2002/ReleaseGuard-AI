import { describe, it, expect } from "vitest";
import { reposForUser, repoForUserQuery, analysisForUserQuery,transitionQuery, staleQuery } from "@/lib/db/queries";

describe("user scoping", () => {
  it("repo listing is filtered through user_repos", () => {
    const { sql, params } = reposForUser(42).toSQL();
    expect(sql).toContain('"user_repos"');
    expect(sql).toContain('"user_repos"."user_id" = $1');
    expect(sql).not.toContain('"user_installations"'); // access is per repo, not per installation
    expect(params).toContain(42);
  });
});

describe("user scoping of single-record reads", () => {
  it("repoForUser filters through user_repos", () => {
    const { sql, params } = repoForUserQuery(42, 7).toSQL();
    expect(sql).toMatch(/"user_repos"\."user_id" = \$\d+/);
    expect(params).toContain(42);
    expect(params).toContain(7);
  });
  it("analysisForUser filters through user_repos", () => {
    const { sql, params } = analysisForUserQuery(42, "an-id").toSQL();
    expect(sql).toMatch(/"user_repos"\."user_id" = \$\d+/);
    expect(params).toContain(42);
    expect(params).toContain("an-id");
  });
});

describe("store query shapes", () => {
  it("transitionAnalysis is a single compare-and-set UPDATE ... RETURNING", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    const { sql, params } = transitionQuery("abc", ["analysing", "testing"], { state: "decided", createdAt: at, decidedAt: at }).toSQL();
    expect(sql.toLowerCase()).toContain("update");
    expect(sql).toContain('"state" in (');
    expect(sql.toLowerCase()).toContain("returning");
    expect(sql).toContain('"created_at" =');
    expect(sql).toContain('"decided_at" =');
    expect(params).toEqual(expect.arrayContaining(["abc", "analysing", "testing", "decided"]));
  });
  it("listStale filters analysing/testing older than the cutoff", () => {
    const { sql, params } = staleQuery(new Date("2026-01-01T00:00:00Z")).toSQL();
    expect(sql).toContain('"state" in (');
    expect(sql).toContain('"created_at" <');
    expect(params).toEqual(expect.arrayContaining(["analysing", "testing"]));
  });
});
