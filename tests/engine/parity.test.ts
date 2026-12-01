import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { analyzeChange } from "@/lib/engine/changeiq";
import { impactOf } from "@/lib/engine/impact";
import { retrieve } from "@/lib/engine/bugdna";
import { selectTests } from "@/lib/engine/testpilot";

const root = path.join(__dirname, "../../demo");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const getSource = (p: string) => { const f = path.join(root, "primeshop/baseline", p); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; };
const modules = JSON.parse(read("data/modules.json"));
const map = { files: (p: string) => modules.files[p] ?? null, consumers: modules.consumers, apis: modules.apis };

describe("TS engine matches the demo engine on PR #142", () => {
  const change = analyzeChange(read("scenarios/pr-142.diff"), getSource);
  const impact = impactOf(change.files.map((f) => f.path), map);
  const { matches } = retrieve({ tokens: change.tokens, impact, defects: JSON.parse(read("data/defects.json")), minScore: 0.4, topK: 5 });

  it("finds priceCart and the high signals", () => {
    expect(change.functions).toEqual(["priceCart"]);
    expect(change.signals.filter((s) => s.severity === "high").map((s) => s.title)).toEqual(["Boundary check removed", 'Output field "refundable" changed']);
  });
  it("maps checkout to four downstream modules", () => {
    expect(impact.modules.map((m) => `${m.module}@${m.depth}`)).toEqual(["checkout@0", "payments@1", "orders@1", "inventory@1", "refunds@2"]);
  });
  it("ranks BUG-207, BUG-311, BUG-279 with the demo scores", () => {
    expect(matches.slice(0, 3).map((m) => [m.id, m.score])).toEqual([["BUG-207", 0.68], ["BUG-311", 0.54], ["BUG-279", 0.53]]);
  });
  it("selects 10 of 13 tests", () => {
    expect(selectTests(impact, matches, JSON.parse(read("data/tests.json"))).filter((t) => t.selected)).toHaveLength(10);
  });
});
