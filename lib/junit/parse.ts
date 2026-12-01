import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { RegisteredTest, TestCaseResult } from "@/lib/engine/types";

type Node = Record<string, unknown>;
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

export function parseJUnit(xml: string, registry: RegisteredTest[]): TestCaseResult[] {
  if (XMLValidator.validate(xml) !== true) throw new Error("Unreadable JUnit XML");
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(xml) as Node;
  // match by path suffix: runners report absolute paths, the registry holds repo-relative ones
  const resolve = (file: string) => registry.find((t) => file === t.file || file.endsWith("/" + t.file)) ?? null;
  const out: TestCaseResult[] = [];
  const visitSuite = (suite: Node, inheritedFile: string) => {
    const file = String(suite.file ?? inheritedFile ?? "");
    for (const tc of arr(suite.testcase as Node | Node[])) {
      if (tc.skipped !== undefined) continue;
      const caseFile = String(tc.file ?? file ?? "").replace(/\\/g, "/");
      const fail = (tc.failure ?? tc.error) as Node | string | undefined;
      const t = resolve(caseFile);
      const r: TestCaseResult = { testId: t?.id ?? null, file: t?.file ?? caseFile, name: String(tc.name ?? ""), status: fail !== undefined ? "fail" : "pass", ms: Math.round(Number(tc.time ?? 0) * 1000) };
      if (fail !== undefined) r.error = typeof fail === "object" ? String(fail.message ?? fail["#text"] ?? "failed").split("\n")[0] : String(fail).split("\n")[0];
      out.push(r);
    }
    for (const child of arr(suite.testsuite as Node | Node[])) visitSuite(child, file);
  };
  const roots = doc.testsuites ? [doc.testsuites as Node] : arr(doc.testsuite as Node | Node[]);
  for (const r of roots) visitSuite(r, "");
  return out;
}
