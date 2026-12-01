// Builds the primeshop-demo repository contents from the in-repo PrimeShop demo.
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? "primeshop-demo");
const root = path.resolve(import.meta.dirname, "..");
const demo = path.join(root, "demo");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

fs.cpSync(path.join(demo, "primeshop/baseline"), path.join(out, "src"), { recursive: true });
fs.mkdirSync(path.join(out, "tests"));
for (const f of fs.readdirSync(path.join(demo, "tests/primeshop"))) {
  let text = fs.readFileSync(path.join(demo, "tests/primeshop", f), "utf8");
  if (f === "_app.js") text = 'const path = require("node:path");\nmodule.exports = (mod) => require(path.join(__dirname, "../src", mod));\n';
  fs.writeFileSync(path.join(out, "tests", f), text);
}
const tests = JSON.parse(fs.readFileSync(path.join(demo, "data/tests.json"), "utf8"));
const modules = JSON.parse(fs.readFileSync(path.join(demo, "data/modules.json"), "utf8"));
const pathsByModule = {};
for (const [file, mod] of Object.entries(modules.files)) (pathsByModule[mod] ??= []).push(`src/${file}`);
const yaml = [
  "version: 1",
  'test_command: "node --test --test-reporter=spec --test-reporter=junit --test-reporter-destination=stdout --test-reporter-destination=junit.xml {tests}"',
  "junit_path: junit.xml",
  "modules:",
  ...Object.entries(modules.consumers).map(([m, c]) => `  ${m}: { paths: [${pathsByModule[m].map((p) => `"${p}"`).join(", ")}], consumers: [${c.join(", ")}] }`),
  "tests:",
  ...tests.map((t) => `  - { file: tests/${t.file}, modules: [${t.modules.join(", ")}], smoke: ${t.smoke}, critical: ${t.critical} }`),
  "",
].join("\n");
fs.writeFileSync(path.join(out, ".releaseguard.yml"), yaml);
fs.mkdirSync(path.join(out, ".github/workflows"), { recursive: true });
fs.copyFileSync(path.join(root, "templates/releaseguard-workflow.yml"), path.join(out, ".github/workflows/releaseguard.yml"));
fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({ name: "primeshop-demo", private: true, scripts: { test: "node --test tests/*.test.js" } }, null, 2) + "\n");
fs.writeFileSync(path.join(out, "README.md"), "# PrimeShop demo\n\nSynthetic shop used to demonstrate ReleaseGuard AI. Fake payments only.\n");

for (const n of [142, 143]) {
  const diff = fs.readFileSync(path.join(demo, `scenarios/pr-${n}.diff`), "utf8").replaceAll("a/checkout/", "a/src/checkout/").replaceAll("b/checkout/", "b/src/checkout/");
  fs.writeFileSync(path.join(out, "..", `primeshop-pr-${n}.diff`), diff);
}
const defects = JSON.parse(fs.readFileSync(path.join(demo, "data/defects.json"), "utf8")).filter((d) => d.verified);
const csv = (s) => `"${String(s).replaceAll('"', "'")}"`;
fs.writeFileSync(path.join(out, "..", "defects.csv"), ["id,title,description,module,severity,tests", ...defects.map((d) => [d.id, csv(d.title), csv(d.description), d.module, d.severity, d.tests.map((t) => `tests/${t}.test.js`).join(";")].join(","))].join("\n") + "\n");
console.log("primeshop-demo written to", out);
