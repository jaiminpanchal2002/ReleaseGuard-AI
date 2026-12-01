import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { RegisteredTest, TestCaseResult } from "@/lib/engine/types";

type Node = Record<string, unknown>;
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

// Runners report Windows or ./-prefixed paths; the registry holds clean repo-relative ones.
const norm = (p: string) => p.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
const firstLine = (s: unknown) => String(s ?? "").trim().split("\n")[0].trim();

export function parseJUnit(xml: string, registry: RegisteredTest[]): TestCaseResult[] {
  if (XMLValidator.validate(xml) !== true) throw new Error("Unreadable JUnit XML");
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml) as Node;

  // Runners report absolute paths, the registry holds repo-relative ones: a registry path matches
  // when it equals the runner path or is a "/"-bounded suffix of it. The longest match wins, and a
  // tie between different entries resolves to null so an ambiguous result never gets attributed.
  const resolve = (file: string): RegisteredTest | null => {
    const n = norm(file);
    if (!n) return null;
    let best: RegisteredTest[] = [];
    let bestLen = -1;
    for (const t of registry) {
      const rp = norm(t.file);
      if (!rp || (n !== rp && !n.endsWith("/" + rp))) continue;
      if (rp.length > bestLen) { best = [t]; bestLen = rp.length; }
      else if (rp.length === bestLen) best.push(t);
    }
    return best.length === 1 ? best[0] : null;
  };

  // pytest style: classname "tests.test_cart" or "tests.test_cart.TestCart" points at tests/test_cart.py.
  const fileFromClassname = (classname: string): string => {
    const parts = classname.split(".").filter(Boolean);
    if (parts.length === 0) return "";
    const candidates: string[] = [];
    for (let len = parts.length; len >= 1 && len >= parts.length - 1; len--) {
      candidates.push(parts.slice(0, len).join("/") + ".py");
    }
    return candidates.find((c) => resolve(c) !== null) ?? candidates[0];
  };

  const out: TestCaseResult[] = [];
  const visitSuite = (suite: Node, inheritedFile: string) => {
    const file = String(suite.file ?? inheritedFile ?? "");
    for (const tc of arr(suite.testcase as Node | Node[])) {
      if (tc.skipped !== undefined) continue;
      const classname = String(tc.classname ?? "");
      const caseFile = norm(String(tc.file ?? file ?? "") || (classname ? fileFromClassname(classname) : ""));
      const failNode = tc.failure ?? tc.error;
      const fail = (Array.isArray(failNode) ? failNode[0] : failNode) as Node | string | undefined;
      const t = resolve(caseFile);
      const r: TestCaseResult = { testId: t?.id ?? null, file: t?.file ?? caseFile, name: String(tc.name ?? ""), status: fail !== undefined ? "fail" : "pass", ms: Math.round(Number(tc.time ?? 0) * 1000) };
      if (fail !== undefined) {
        const node = typeof fail === "object" && fail !== null ? fail : null;
        r.error = firstLine(node?.message) || firstLine(node ? node["#text"] : fail) || "failed";
      }
      out.push(r);
    }
    for (const child of arr(suite.testsuite as Node | Node[])) visitSuite(child, file);
  };
  const roots = doc.testsuites ? [doc.testsuites as Node] : arr(doc.testsuite as Node | Node[]);
  for (const r of roots) visitSuite(r, "");
  return out;
}
