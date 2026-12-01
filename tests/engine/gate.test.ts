import { describe, it, expect } from "vitest";
import { assess } from "@/lib/engine/decide";
import { DEFAULT_POLICY } from "@/lib/engine/types";

const quiet = { change: { parsed: [], files: [], functions: [], signals: [], tokens: [] }, impact: { changed: [], modules: [], unmapped: [] }, matches: [], policy: DEFAULT_POLICY };
const one = (critical: boolean) => [{ id: "t1", file: "t1.test.js", modules: [], smoke: false, critical, reasons: ["x"], selected: true }];
const res = (status: "pass" | "fail") => ({ results: [{ testId: "t1", file: "t1.test.js", name: "t", status, ms: 1 }] });

describe("ReleaseGate", () => {
  it("never returns GO when a critical test failed", () => expect(assess({ ...quiet, selection: one(true), run: res("fail") }).decision).toBe("NO_GO"));
  it("INCOMPLETE when results are missing", () => expect(assess({ ...quiet, selection: one(false), run: { results: [] } }).decision).toBe("INCOMPLETE"));
  it("INCOMPLETE on infrastructure error", () => expect(assess({ ...quiet, selection: one(false), run: { results: [], infraError: "timeout" } }).decision).toBe("INCOMPLETE"));
  it("INCOMPLETE when nothing was selected", () => expect(assess({ ...quiet, selection: [], run: { results: [] } }).decision).toBe("INCOMPLETE"));
  it("a critical test with no result is never GO (INCOMPLETE)", () => {
    const selection = [...one(false), { id: "t2", file: "t2.test.js", modules: [], smoke: true, critical: true, reasons: ["x"], selected: true }];
    expect(assess({ ...quiet, selection, run: res("pass") }).decision).toBe("INCOMPLETE"); // t1 passed, critical t2 has no result
  });
  it("a non-critical failure gives REVIEW, not GO", () => {
    const v = assess({ ...quiet, selection: one(false), run: res("fail") });
    expect(v.risk).toBeLessThan(DEFAULT_POLICY.bands.review); // low risk alone would be GO
    expect(v.decision).toBe("REVIEW");
  });
  it("GO only with full passing evidence", () => expect(assess({ ...quiet, selection: one(true), run: res("pass") }).decision).toBe("GO"));
});
