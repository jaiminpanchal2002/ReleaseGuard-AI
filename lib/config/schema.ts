import YAML from "yaml";
import { z } from "zod";
import { DEFAULT_POLICY, type ModuleMap, type Policy, type RegisteredTest } from "@/lib/engine/types";

const TEST_PATH = /^[\w./-]+$/;
const SAFE_PATH = (p: string) => !p.startsWith("/") && !p.startsWith("-") && !p.split("/").includes("..");
const SAFE_MSG = "test file paths must be relative, without .. segments or a leading -";
const Schema = z.object({
  version: z.literal(1),
  test_command: z.string().min(1).refine((s) => s.includes("{tests}"), "test_command must contain {tests}"),
  junit_path: z.string().regex(TEST_PATH).refine(SAFE_PATH, SAFE_MSG),
  modules: z.record(z.string().regex(/^[\w-]+$/), z.object({ paths: z.array(z.string().min(1)).min(1), consumers: z.array(z.string()).default([]), apis: z.array(z.string()).default([]) }).strict()),
  tests: z.array(z.object({ file: z.string().regex(TEST_PATH, "test file paths may only contain letters, digits, _ . / -").refine(SAFE_PATH, SAFE_MSG), modules: z.array(z.string()).min(1), smoke: z.boolean().default(false), critical: z.boolean().default(false) }).strict()),
  policy: z.object({
    weights: z.object({ tests: z.number(), change: z.number(), history: z.number(), coverage: z.number(), performance: z.number() }).strict(),
    bands: z.object({ review: z.number(), no_go: z.number() }).strict(),
  }).strict().optional(),
}).strict();

export interface RepoConfig { testCommand: string; junitPath: string; moduleMap: ModuleMap; tests: RegisteredTest[]; policy: Policy }

// Minimal glob: **/ = zero or more directories, ** = anything, * = within one segment, ? = one non-slash char.
export function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function parseConfig(text: string): { ok: true; config: RepoConfig } | { ok: false; errors: string[] } {
  let raw: unknown;
  try { raw = YAML.parse(text); } catch (e) { return { ok: false, errors: [`YAML: ${(e as Error).message}`] }; }
  const r = Schema.safeParse(raw);
  if (!r.success) return { ok: false, errors: r.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`) };
  const c = r.data;
  const names = new Set(Object.keys(c.modules));
  const errors: string[] = [];
  for (const [m, def] of Object.entries(c.modules)) for (const x of def.consumers) if (!names.has(x)) errors.push(`modules.${m}.consumers: unknown module "${x}"`);
  c.tests.forEach((t, i) => t.modules.forEach((m) => { if (!names.has(m)) errors.push(`tests.${i}.modules: unknown module "${m}"`); }));
  // JUnit results are matched to entries by file, so each file may appear only once.
  c.tests.forEach((t, i) => { if (c.tests.findIndex((u) => u.file === t.file) < i) errors.push(`tests.${i}.file: "${t.file}" is listed more than once`); });
  if (errors.length) return { ok: false, errors };
  const matchers = Object.entries(c.modules).flatMap(([m, def]) => def.paths.map((p) => [globToRegExp(p), m] as const));
  return {
    ok: true,
    config: {
      testCommand: c.test_command,
      junitPath: c.junit_path,
      moduleMap: {
        files: (p) => matchers.find(([re]) => re.test(p))?.[1] ?? null,
        consumers: Object.fromEntries(Object.entries(c.modules).map(([m, d]) => [m, d.consumers])),
        apis: Object.fromEntries(Object.entries(c.modules).map(([m, d]) => [m, d.apis])),
      },
      tests: c.tests.map((t) => ({ id: t.file, file: t.file, modules: t.modules, smoke: t.smoke, critical: t.critical })),
      policy: c.policy ? { weights: c.policy.weights, bands: { review: c.policy.bands.review, noGo: c.policy.bands.no_go } } : DEFAULT_POLICY,
    },
  };
}
