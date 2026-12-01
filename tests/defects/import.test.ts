import { describe, it, expect } from "vitest";
import { defectsFromIssues, defectsFromUpload } from "@/lib/defects/import";

describe("defect import", () => {
  it("maps issues to defects, guessing module and severity from labels", () => {
    const [d] = defectsFromIssues([{ number: 311, title: "Refund exceeded charge", body: "after coupon", labels: ["bug", "critical", "refunds"] }], ["refunds", "cart"]);
    expect(d).toMatchObject({ source: "github_issue", externalRef: "#311", module: "refunds", severity: "critical", title: "Refund exceeded charge" });
  });
  it("parses CSV with a header row and rejects bad severities", () => {
    const ok = defectsFromUpload("id,title,description,module,severity,tests\nBUG-1,Neg total,discount not capped,checkout,high,tests/a.test.js;tests/b.test.js", "csv");
    expect(ok).toMatchObject({ ok: true, rows: [{ externalRef: "BUG-1", tests: ["tests/a.test.js", "tests/b.test.js"] }] });
    expect(defectsFromUpload("id,title,description,module,severity,tests\nBUG-2,x,y,cart,urgent,", "csv").ok).toBe(false);
  });
  it("parses JSON arrays", () => {
    expect(defectsFromUpload(JSON.stringify([{ id: "BUG-3", title: "t", description: "d", module: "cart", severity: "low", tests: [] }]), "json").ok).toBe(true);
  });
});
