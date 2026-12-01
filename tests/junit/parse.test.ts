import { describe, it, expect } from "vitest";
import { parseJUnit } from "@/lib/junit/parse";

const registry = [
  { id: "tests/refunds.test.js", file: "tests/refunds.test.js", modules: ["refunds"], smoke: false, critical: true },
  { id: "tests/cart.test.js", file: "tests/cart.test.js", modules: ["cart"], smoke: true, critical: false },
];

describe("parseJUnit", () => {
  it("reads node:test style output with file attributes", () => {
    const xml = `<?xml version="1.0"?><testsuites>
      <testcase name="refund never exceeds charge" time="0.012" classname="test" file="/home/runner/work/x/x/tests/refunds.test.js"><failure message="refund 90.00 exceeds captured charge 36.00">stack</failure></testcase>
      <testcase name="adds item" time="0.003" classname="test" file="/home/runner/work/x/x/tests/cart.test.js"/>
    </testsuites>`;
    expect(parseJUnit(xml, registry)).toEqual([
      { testId: "tests/refunds.test.js", file: "tests/refunds.test.js", name: "refund never exceeds charge", status: "fail", ms: 12, error: "refund 90.00 exceeds captured charge 36.00" },
      { testId: "tests/cart.test.js", file: "tests/cart.test.js", name: "adds item", status: "pass", ms: 3 },
    ]);
  });
  it("falls back to the suite file and classname (jest-junit, pytest)", () => {
    const xml = `<testsuites><testsuite name="cart" file="tests/cart.test.js"><testcase name="a" classname="cart a" time="0.1"><error message="boom"/></testcase></testsuite></testsuites>`;
    expect(parseJUnit(xml, registry)[0]).toMatchObject({ testId: "tests/cart.test.js", status: "fail", error: "boom" });
  });
  it("treats skipped tests as not executed", () => {
    expect(parseJUnit(`<testsuite file="tests/cart.test.js"><testcase name="s"><skipped/></testcase></testsuite>`, registry)).toEqual([]);
  });
  it("throws on garbage", () => expect(() => parseJUnit("not xml <", registry)).toThrow("Unreadable JUnit XML"));
});
