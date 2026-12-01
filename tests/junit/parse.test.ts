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
  it("falls back to the suite file when the testcase has no file attribute (jest-junit)", () => {
    const xml = `<testsuites><testsuite name="cart" file="tests/cart.test.js"><testcase name="a" classname="cart a" time="0.1"><error message="boom"/></testcase></testsuite></testsuites>`;
    expect(parseJUnit(xml, registry)[0]).toMatchObject({ testId: "tests/cart.test.js", status: "fail", error: "boom" });
  });
  it("prefers the longest registry path when suffixes overlap", () => {
    const reg = [
      { id: "tests/a.test.js", file: "tests/a.test.js", modules: [], smoke: false, critical: false },
      { id: "pkg/tests/a.test.js", file: "pkg/tests/a.test.js", modules: [], smoke: false, critical: false },
    ];
    const xml = `<testsuite><testcase name="n" file="/w/pkg/tests/a.test.js"/></testsuite>`;
    expect(parseJUnit(xml, reg)[0]).toMatchObject({ testId: "pkg/tests/a.test.js", file: "pkg/tests/a.test.js" });
  });
  it("resolves to null when two different registry entries tie for the longest match", () => {
    const reg = [
      { id: "first", file: "tests/a.test.js", modules: [], smoke: false, critical: false },
      { id: "second", file: "tests/a.test.js", modules: [], smoke: false, critical: false },
    ];
    const xml = `<testsuite><testcase name="n" file="/w/tests/a.test.js"/></testsuite>`;
    expect(parseJUnit(xml, reg)[0]).toMatchObject({ testId: null, file: "/w/tests/a.test.js" });
  });
  it("only matches registry paths on a / boundary", () => {
    const reg = [{ id: "a", file: "a.test.js", modules: [], smoke: false, critical: false }];
    const xml = `<testsuite><testcase name="n" file="/w/xa.test.js"/></testsuite>`;
    expect(parseJUnit(xml, reg)[0].testId).toBeNull();
  });
  it("normalises Windows separators and a leading ./", () => {
    const xml = `<testsuite><testcase name="n" file="C:\\w\\tests\\cart.test.js"/><testcase name="m" file="./tests/cart.test.js"/></testsuite>`;
    const out = parseJUnit(xml, registry);
    expect(out.map((r) => r.testId)).toEqual(["tests/cart.test.js", "tests/cart.test.js"]);
  });
  it("derives the file from a pytest classname when no file is given", () => {
    const reg = [{ id: "tests/test_cart.py", file: "tests/test_cart.py", modules: [], smoke: false, critical: false }];
    const xml = `<testsuite><testcase classname="tests.test_cart" name="test_add" time="0.01"/><testcase classname="tests.test_cart.TestCart" name="test_remove" time="0.01"/></testsuite>`;
    expect(parseJUnit(xml, reg).map((r) => r.testId)).toEqual(["tests/test_cart.py", "tests/test_cart.py"]);
  });
  it("uses the first trimmed line of the failure text when message is empty or absent", () => {
    const xml = `<testsuite file="tests/cart.test.js"><testcase name="a"><failure>AssertionError: boom\n  at x</failure></testcase><testcase name="b"><failure message="">AssertionError: boom\n  at x</failure></testcase><testcase name="c"><failure/></testcase></testsuite>`;
    expect(parseJUnit(xml, registry).map((r) => r.error)).toEqual(["AssertionError: boom", "AssertionError: boom", "failed"]);
  });
  it("treats skipped tests as not executed", () => {
    expect(parseJUnit(`<testsuite file="tests/cart.test.js"><testcase name="s"><skipped/></testcase></testsuite>`, registry)).toEqual([]);
  });
  it("throws on garbage", () => expect(() => parseJUnit("not xml <", registry)).toThrow("Unreadable JUnit XML"));
});
