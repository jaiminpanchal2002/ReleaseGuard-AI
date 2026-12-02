import { describe, it, expect } from "vitest";
import { parseConfig, globToRegExp } from "@/lib/config/schema";
import { starterConfig } from "@/lib/config/starter";

const good = `
version: 1
test_command: "node --test --test-reporter=junit --test-reporter-destination=junit.xml {tests}"
junit_path: junit.xml
modules:
  checkout: { paths: ["checkout/**"], consumers: [payments] }
  payments: { paths: ["payments.js"], consumers: [] }
tests:
  - { file: tests/smoke-checkout.test.js, modules: [checkout], smoke: true, critical: true }
`;

describe("parseConfig", () => {
  it("rejects a test file listed twice (JUnit results could not be matched)", () => {
    const r = parseConfig(good + "  - { file: tests/smoke-checkout.test.js, modules: [payments] }\n");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toContain("listed more than once");
  });
  it("accepts a valid file and maps paths to modules with globs", () => {
    const r = parseConfig(good);
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(r.config.moduleMap.files("checkout/pricing.js")).toBe("checkout");
    expect(r.config.moduleMap.files("payments.js")).toBe("payments");
    expect(r.config.moduleMap.files("other.js")).toBeNull();
    expect(r.config.tests[0]).toMatchObject({ id: "tests/smoke-checkout.test.js", critical: true, smoke: true });
    expect(r.config.policy.bands.noGo).toBe(65);
  });
  it("rejects unknown keys, bad test paths and unknown modules", () => {
    expect(parseConfig(good + "\nextra: 1").ok).toBe(false);
    expect(parseConfig(good.replace("tests/smoke-checkout.test.js", "tests/x.js; rm -rf /")).ok).toBe(false);
    expect(parseConfig(good.replace("modules: [checkout]", "modules: [nope]")).ok).toBe(false);
  });
  it("requires {tests} in the command", () => {
    expect(parseConfig(good.replace(" {tests}", "")).ok).toBe(false);
  });
});

describe("starterConfig", () => {
  it("creates one module per top-level source folder and registers test files", () => {
    const text = starterConfig(["src/cart/a.ts", "src/checkout/b.ts", "tests/cart.test.ts", "README.md", "package.json"]);
    const r = parseConfig(text);
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(Object.keys(r.config.moduleMap.consumers)).toEqual(["cart", "checkout"]);
    expect(r.config.tests.map((t) => t.file)).toEqual(["tests/cart.test.ts"]);
  });
});

describe("globToRegExp", () => {
  it("keeps ** within segment boundaries", () => {
    const re = globToRegExp("src/**/x.ts");
    expect(re.test("src/x.ts")).toBe(true);
    expect(re.test("src/a/b/x.ts")).toBe(true);
    expect(re.test("src/ax.ts")).toBe(false);
    const foo = globToRegExp("**/foo.js");
    expect(foo.test("foo.js")).toBe(true);
    expect(foo.test("a/foo.js")).toBe(true);
    expect(foo.test("xfoo.js")).toBe(false);
  });
  it("keeps * within one segment", () => {
    expect(globToRegExp("*.js").test("a/b.js")).toBe(false);
    expect(globToRegExp("*.js").test("b.js")).toBe(true);
  });
  it("treats ? as one non-slash character", () => {
    expect(globToRegExp("a?.js").test("ab.js")).toBe(true);
    expect(globToRegExp("a?.js").test("a/.js")).toBe(false);
  });
});

describe("test and junit paths", () => {
  it("rejects parent segments, absolute paths and a leading dash", () => {
    expect(parseConfig(good.replace("tests/smoke-checkout.test.js", "../x.test.js")).ok).toBe(false);
    expect(parseConfig(good.replace("tests/smoke-checkout.test.js", "/abs/x.test.js")).ok).toBe(false);
    expect(parseConfig(good.replace("tests/smoke-checkout.test.js", "-rf.test.js")).ok).toBe(false);
    expect(parseConfig(good.replace("junit_path: junit.xml", "junit_path: ../junit.xml")).ok).toBe(false);
  });
});

describe("starterConfig module names and ownership", () => {
  it("falls back to the full root when short module names collide", () => {
    const r = parseConfig(starterConfig(["src/cart/a.ts", "lib/cart/b.ts", "tests/cart.test.ts"]));
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(Object.keys(r.config.moduleMap.consumers).sort()).toEqual(["lib-cart", "src-cart"]);
  });
  it("assigns tests by whole segment or file stem, falling back to the first module", () => {
    // "api" sorts first, so it is the fallback; a substring match would wrongly send cartography to "cart"
    const r = parseConfig(starterConfig(["src/api/a.ts", "src/cart/b.ts", "src/checkout/c.ts", "tests/cartography.test.ts", "tests/cart.test.ts"]));
    if (!r.ok) throw new Error(r.errors.join("; "));
    const byFile = Object.fromEntries(r.config.tests.map((t) => [t.file, t.modules]));
    expect(byFile["tests/cartography.test.ts"]).toEqual(["api"]);
    expect(byFile["tests/cart.test.ts"]).toEqual(["cart"]);
  });
});
