import { describe, it, expect } from "vitest";
import { repoUpsertQuery } from "@/lib/db/queries";

describe("repo upsert", () => {
  it("conflict update leaves default_branch alone when it is not provided", () => {
    const { sql } = repoUpsertQuery(1, { id: 5, full_name: "acme/shop" }).toSQL();
    const [insertPart, updatePart] = sql.split("on conflict");
    expect(insertPart).toContain('"default_branch"');
    expect(updatePart).not.toContain("default_branch");
  });
  it("conflict update sets default_branch when provided", () => {
    const { sql } = repoUpsertQuery(1, { id: 5, full_name: "acme/shop", default_branch: "develop" }).toSQL();
    expect(sql.split("on conflict")[1]).toContain('"default_branch"');
  });
});
