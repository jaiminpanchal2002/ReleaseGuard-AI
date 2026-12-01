import { describe, it, expect } from "vitest";
import { parseConfig } from "@/lib/config/schema";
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
