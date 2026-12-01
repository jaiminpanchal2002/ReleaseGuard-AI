# ReleaseGuard Real App (v1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Next.js app at `/app` where a team signs in with GitHub, connects repos via a GitHub App, and every pull request gets a GO / REVIEW / NO_GO / INCOMPLETE check built from the real diff, verified defects, and real test results from the repo's own GitHub Actions.

**Architecture:** One Next.js (App Router) project at the repo root serves the existing presentation (`/`), the existing offline demo (`/demo`) and the product (`/app`). Two webhook-driven phases: Phase A (PR event → analyse → dispatch the ReleaseGuard workflow) and Phase B (`workflow_run` completed → parse JUnit → decide → complete the check run). Pure modules (`lib/engine`, `lib/config`, `lib/junit`) are wrapped by adapters (`lib/github`, `lib/db`) and orchestrated by `lib/pipeline`, which receives its adapters as parameters so it is testable with in-memory fakes.

**Tech Stack:** Next.js 15.3.3, React 19.1.0, TypeScript 5.8.3, Tailwind CSS 3.4.17, Vitest 3.1.4, zod 3.25.28, yaml 2.8.0, fast-xml-parser 5.2.3, drizzle-orm 0.43.1, drizzle-kit 0.31.1, @neondatabase/serverless 1.0.0, @octokit/app 16.0.1, @octokit/webhooks-methods 6.0.0, iron-session 8.0.4, jszip 3.10.1.

**Spec:** `docs/superpowers/specs/2026-12-01-releaseguard-real-app-design.md`

## Global Constraints

- Node.js ≥ 20; package manager npm; all dependency versions pinned exactly as listed above (no `^`/`~`).
- `/` must keep serving `presentation/ReleaseGuard-AI-Presentation.html` and `/media/*`; `/demo` must keep the current offline demo working (its engine stays the JS one in `demo/engine`).
- Never return GO unless every selected test has a parsed result and no critical test failed.
- `.releaseguard.yml` is always read from the repository's **default branch**, never from the PR head.
- Only test file paths declared in `.releaseguard.yml` are passed to the workflow; paths must match `^[\w./-]+$`.
- Secrets only from environment variables: `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_SLUG`, `GITHUB_WEBHOOK_SECRET`, `SESSION_SECRET` (≥ 32 chars), `DATABASE_URL`, `CRON_SECRET`, `APP_URL`.
- Check run name is exactly `ReleaseGuard`; workflow file is `.github/workflows/releaseguard.yml`; results artifact is `releaseguard-results`; workflow run name is `releaseguard-<analysisId>`.
- Results timeout: 30 minutes; cron every 10 minutes.
- Commit after every task with the attribution line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

```
package.json                     # Next.js app (replaces the zero-dependency one)
next.config.ts                   # rewrites: / → presentation, /media, /demo
tsconfig.json  vitest.config.ts  tailwind.config.ts  postcss.config.mjs  drizzle.config.ts
vercel.json                      # cron only
middleware.ts                    # protects /app/* except /app (landing)
public/presentation/…            # moved presentation (html, media, pdf)
public/demo/index.html           # moved demo UI
app/layout.tsx  app/globals.css
app/api/bootstrap/route.ts       # demo API (wraps demo/engine)
app/api/run/route.ts             # demo API (SSE, wraps demo/engine)
app/api/auth/login/route.ts  app/api/auth/callback/route.ts  app/api/auth/logout/route.ts
app/api/github/webhook/route.ts
app/api/cron/timeouts/route.ts
app/api/analyses/route.ts        # manual "analyse this PR URL"
app/api/repos/[id]/setup-pr/route.ts
app/api/repos/[id]/defects/route.ts           # import issues / upload / verify
app/app/page.tsx                 # landing + sign in
app/app/repos/page.tsx           # repo list
app/app/repos/[id]/page.tsx      # setup status, defects, analyses
app/app/analyses/[id]/page.tsx   # analysis detail + report download
lib/engine/{changeiq,impact,bugdna,testpilot,decide,report,types}.ts
lib/config/{schema,starter}.ts
lib/junit/parse.ts
lib/db/{schema,client,queries}.ts
lib/github/{app,client,diff,checks}.ts
lib/pipeline/{ports,phase-a,phase-b,timeouts,fakes}.ts
lib/auth/session.ts
lib/defects/import.ts
templates/releaseguard-workflow.yml
scripts/make-demo-repo.mjs       # builds primeshop-demo contents
docs/github-app-setup.md         # click-by-click setup + manifest
tests/**                          # vitest
```

---

### Task 1: Next.js scaffold that keeps the presentation and demo working

**Files:**
- Create: `package.json` (replace), `next.config.ts`, `tsconfig.json`, `vitest.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `app/layout.tsx`, `app/globals.css`, `app/api/bootstrap/route.ts`, `app/api/run/route.ts`, `tests/smoke/routes.test.ts`
- Move: `presentation/ReleaseGuard-AI-Presentation.html` → `public/presentation/index.html`; `presentation/media/` → `public/presentation/media/`; `presentation/ReleaseGuard-AI-Presentation.pdf` → `public/presentation/ReleaseGuard-AI-Presentation.pdf`; `demo/ui/index.html` → `public/demo/index.html`
- Delete: `api/bootstrap.js`, `api/run.js`, `local-server.js`
- Modify: `vercel.json`, `.vercelignore`, `README.md` (run instructions)

**Interfaces:**
- Produces: `npm run dev` / `npm run build` / `npm test` scripts; `@/` path alias to repo root used by all later tasks.

- [ ] **Step 1: Replace `package.json`**

```json
{
  "name": "releaseguard-ai",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "next dev -p 4000",
    "build": "next build",
    "start": "next start -p 4000",
    "test": "vitest run",
    "test:demo-engine": "node --test demo/tests/engine/engine.test.js",
    "test:primeshop": "node --test demo/tests/primeshop/*.test.js",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate"
  },
  "dependencies": {
    "@neondatabase/serverless": "1.0.0",
    "@octokit/app": "16.0.1",
    "@octokit/webhooks-methods": "6.0.0",
    "drizzle-orm": "0.43.1",
    "fast-xml-parser": "5.2.3",
    "iron-session": "8.0.4",
    "jszip": "3.10.1",
    "next": "15.3.3",
    "react": "19.1.0",
    "react-dom": "19.1.0",
    "yaml": "2.8.0",
    "zod": "3.25.28"
  },
  "devDependencies": {
    "@types/node": "22.15.21",
    "@types/react": "19.1.5",
    "autoprefixer": "10.4.21",
    "drizzle-kit": "0.31.1",
    "postcss": "8.5.3",
    "tailwindcss": "3.4.17",
    "typescript": "5.8.3",
    "vitest": "3.1.4"
  }
}
```

- [ ] **Step 2: Config files**

`next.config.ts`:
```ts
import type { NextConfig } from "next";

const config: NextConfig = {
  async rewrites() {
    return [
      { source: "/", destination: "/presentation/index.html" },
      { source: "/media/:file", destination: "/presentation/media/:file" },
      { source: "/demo", destination: "/demo/index.html" },
    ];
  },
  // demo/engine spawns `node --test` and reads demo/ files at runtime
  outputFileTracingIncludes: { "/api/run": ["./demo/**/*"], "/api/bootstrap": ["./demo/data/**/*"] },
};
export default config;
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "lib": ["dom", "dom.iterable", "es2022"], "allowJs": true, "skipLibCheck": true,
    "strict": true, "noEmit": true, "esModuleInterop": true, "module": "esnext", "moduleResolution": "bundler",
    "resolveJsonModule": true, "isolatedModules": true, "jsx": "preserve", "incremental": true,
    "plugins": [{ "name": "next" }], "paths": { "@/*": ["./*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules", "video", "brag-output", "demo"]
}
```

`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
```

`tailwind.config.ts`:
```ts
import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { ink: "#0B1628", panel: "#122440", brand: "#172D4E", line: "#24406A", accent: "#4285E8", go: "#16A34A", warn: "#D97706", danger: "#DC2626" },
      fontFamily: { sans: ["DM Sans", "system-ui", "sans-serif"], mono: ["JetBrains Mono", "monospace"] },
    },
  },
} satisfies Config;
```

`postcss.config.mjs`:
```js
export default { plugins: { tailwindcss: {}, autoprefixer: {} } };
```

`app/globals.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
body { @apply bg-ink text-slate-100 font-sans antialiased; }
```

`app/layout.tsx`:
```tsx
import "./globals.css";
export const metadata = { title: "ReleaseGuard AI" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
```

`vercel.json`:
```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs",
  "crons": [{ "path": "/api/cron/timeouts", "schedule": "*/10 * * * *" }]
}
```

`.vercelignore`:
```
.claude
node_modules
brag-output
video
```

- [ ] **Step 3: Move static files and port the two demo API routes**

```bash
mkdir -p public/presentation public/demo
git mv presentation/ReleaseGuard-AI-Presentation.html public/presentation/index.html
git mv presentation/media public/presentation/media
git mv presentation/ReleaseGuard-AI-Presentation.pdf public/presentation/ReleaseGuard-AI-Presentation.pdf
git mv demo/ui/index.html public/demo/index.html
git rm api/bootstrap.js api/run.js local-server.js
```

`app/api/bootstrap/route.ts`:
```ts
import fs from "node:fs";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { listScenarios } = require("@/demo/engine");

export const runtime = "nodejs";
const data = (f: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "demo", "data", f), "utf8"));

export function GET() {
  const defects = data("defects.json") as { verified: boolean }[];
  return Response.json({
    scenarios: listScenarios(),
    consumers: data("modules.json").consumers,
    testsTotal: data("tests.json").length,
    defects: { total: defects.length, verified: defects.filter((d) => d.verified).length },
  });
}
```

`app/api/run/route.ts`:
```ts
import os from "node:os";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runRelease, listScenarios } = require("@/demo/engine");

export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(req: Request) {
  const scenario = new URL(req.url).searchParams.get("scenario");
  if (!listScenarios().some((s: { id: string }) => s.id === scenario)) return Response.json({ error: "Unknown scenario" }, { status: 400 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (stage: string, data: unknown) => controller.enqueue(enc.encode(`event: ${stage}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        await runRelease(scenario, { onStage: send, pace: 900, runsDir: path.join(os.tmpdir(), "releaseguard-runs") });
      } catch (e) {
        send("error", { message: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
```

Note: `demo/engine/index.js` computes `ROOT = path.join(__dirname, "..")`; under Next the module is bundled, so set `ROOT` from `process.cwd()`:

Modify `demo/engine/index.js` line `const ROOT = path.join(__dirname, "..");` to:
```js
const ROOT = fs.existsSync(path.join(__dirname, "..", "data")) ? path.join(__dirname, "..") : path.join(process.cwd(), "demo");
```
and in `demo/engine/execute.js` replace `path.join(__dirname, "reporter.mjs")` with:
```js
[path.join(__dirname, "reporter.mjs"), path.join(process.cwd(), "demo", "engine", "reporter.mjs")].find((p) => fs.existsSync(p))
```

- [ ] **Step 4: Write the smoke test**

`tests/smoke/routes.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import fs from "node:fs";

describe("static assets moved", () => {
  it("presentation, media, pdf and demo exist under public/", () => {
    for (const f of ["public/presentation/index.html", "public/presentation/media/releaseguard-walkthrough.mp4", "public/presentation/ReleaseGuard-AI-Presentation.pdf", "public/demo/index.html"]) {
      expect(fs.existsSync(f), f).toBe(true);
    }
  });
});

describe("demo bootstrap route", () => {
  it("returns two scenarios", async () => {
    const { GET } = await import("@/app/api/bootstrap/route");
    const body = await GET().json();
    expect(body.scenarios.map((s: { id: string }) => s.id)).toEqual(["pr-142", "pr-143"]);
  });
});
```

- [ ] **Step 5: Install, test, build, run**

Run: `npm install && npm test && npm run test:demo-engine && npm run build`
Expected: vitest 2 passed; demo engine 11 passed; Next build succeeds.
Then `npm run dev`, open `http://localhost:4000/`, `/media/releaseguard-walkthrough.jpg`, `/demo` and run PR #142 in the demo: NO_GO, risk 67.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "Move to a Next.js app that keeps the presentation and demo

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: TypeScript engine with injected inputs (parity with the demo engine)

**Files:**
- Create: `lib/engine/types.ts`, `lib/engine/changeiq.ts`, `lib/engine/impact.ts`, `lib/engine/bugdna.ts`, `lib/engine/testpilot.ts`, `lib/engine/decide.ts`, `lib/engine/report.ts`
- Test: `tests/engine/parity.test.ts`, `tests/engine/gate.test.ts`

**Interfaces:**
- Produces:
  - `parseDiff(text: string): DiffFile[]`
  - `analyzeChange(diffText: string, getSource: (path: string) => string | null): ChangeResult`
  - `impactOf(changedPaths: string[], map: ModuleMap): ImpactResult` where `ModuleMap = { files: (path: string) => string | null; consumers: Record<string, string[]>; apis?: Record<string, string[]> }`
  - `retrieve(args: { tokens: string[]; impact: ImpactResult; defects: Defect[]; minScore?: number; topK?: number }): { matches: Match[]; unverifiedSkipped: number }`
  - `selectTests(impact: ImpactResult, matches: Match[], registry: RegisteredTest[]): SelectedTest[]`
  - `assess(args: { change: ChangeResult; impact: ImpactResult; matches: Match[]; selection: SelectedTest[]; run: RunEvidence; policy: Policy }): Verdict`
  - `toMarkdown(report: Report): string`

- [ ] **Step 1: Types**

`lib/engine/types.ts`:
```ts
export type Severity = "critical" | "high" | "medium" | "low";
export interface DiffLine { op: " " | "+" | "-"; text: string }
export interface DiffHunk { oldStart: number; newStart: number; lines: DiffLine[] }
export interface DiffFile { path: string; hunks: DiffHunk[] }
export interface Signal { severity: "high" | "medium" | "low"; file: string; title: string; detail: string; keywords: string[] }
export interface ChangeResult { parsed: DiffFile[]; files: { path: string; added: number; removed: number }[]; functions: string[]; signals: Signal[]; tokens: string[] }
export interface ModuleMap { files: (path: string) => string | null; consumers: Record<string, string[]>; apis?: Record<string, string[]> }
export interface ImpactResult { changed: string[]; modules: { module: string; depth: number; apis: string[] }[]; unmapped: string[] }
export interface Defect { id: string; module: string; severity: Severity; verified: boolean; title: string; description: string; tests: string[] }
export interface Match { id: string; title: string; module: string; severity: Severity; tests: string[]; lexical: number; score: number; used: boolean }
export interface RegisteredTest { id: string; file: string; modules: string[]; smoke: boolean; critical: boolean }
export interface SelectedTest extends RegisteredTest { reasons: string[]; selected: boolean }
export interface TestCaseResult { testId: string | null; file: string; name: string; status: "pass" | "fail"; ms: number; error?: string }
export interface RunEvidence { results: TestCaseResult[]; infraError?: string | null }
export interface Policy { weights: { tests: number; change: number; history: number; coverage: number; performance: number }; bands: { review: number; noGo: number } }
export type Decision = "GO" | "REVIEW" | "NO_GO" | "INCOMPLETE";
export interface Outcome { id: string; critical: boolean; status: "pass" | "fail" | "missing"; cases: TestCaseResult[] }
export interface Verdict { decision: Decision; risk: number; readiness: number; parts: { key: string; weight: number; signal: number; points: number }[]; outcomes: Outcome[]; reasons: { kind: string; text: string }[]; uncovered: string[] }
export interface Report { title: string; generatedAt: string; commit: string; change: Omit<ChangeResult, "parsed" | "tokens">; impact: ImpactResult; matches: Match[]; verdict: Verdict }
export const DEFAULT_POLICY: Policy = { weights: { tests: 30, change: 25, history: 20, coverage: 15, performance: 10 }, bands: { review: 40, noGo: 65 } };
```

- [ ] **Step 2: Write the parity test (fails: modules missing)**

`tests/engine/parity.test.ts`:
```ts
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
```

Run: `npx vitest run tests/engine/parity.test.ts` → Expected: FAIL (cannot resolve `@/lib/engine/changeiq`).

- [ ] **Step 3: Port the engine**

`lib/engine/changeiq.ts`:
```ts
import path from "node:path";
import type { ChangeResult, DiffFile, Signal } from "./types";

const MONEY = /\b(total|subtotal|discount|refund\w*|amount|price|charge\w*)\b/i;
const JS_WORDS = new Set(["const", "let", "var", "return", "function", "require", "module", "exports", "true", "false", "null", "new", "this", "def", "self", "import", "from"]);

function safeRelPath(p: string): string {
  const clean = path.posix.normalize(p);
  if (!clean || clean.startsWith("..") || path.posix.isAbsolute(clean) || clean.includes("\0")) throw new Error(`Unsafe path in diff: ${p}`);
  return clean;
}

export function parseDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffFile["hunks"][number] | null = null;
  for (const line of String(text).replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("diff --git")) { file = hunk = null; continue; }
    if (!hunk && line.startsWith("--- ")) continue;
    if (!hunk && line.startsWith("+++ ")) {
      const target = line.slice(4).trim();
      if (target === "/dev/null") { file = null; continue; } // deleted file: nothing new to analyse
      file = { path: safeRelPath(target.replace(/^b\//, "")), hunks: [] };
      files.push(file);
      continue;
    }
    const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (m && file) { hunk = { oldStart: +m[1], newStart: +m[2], lines: [] }; file.hunks.push(hunk); continue; }
    if (hunk && /^[ +-]/.test(line)) hunk.lines.push({ op: line[0] as " " | "+" | "-", text: line.slice(1) });
  }
  if (!files.length || files.some((f) => !f.hunks.length)) throw new Error("Not a valid unified diff");
  return files;
}

// shortcut: nearest preceding declaration, not a real AST; fine for flat modules, swap for a parser later.
function enclosingFunction(src: string[], lineNo: number): string | null {
  for (let i = Math.min(lineNo, src.length) - 1; i >= 0; i--) {
    if (i < lineNo - 1 && /^}/.test(src[i])) return null;
    const m = src[i].match(/function\s+(\w+)|(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>|def\s+(\w+)\s*\(/);
    if (m) return m[1] || m[2] || m[3];
  }
  return null;
}

function objectFields(lines: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of lines) for (const [, k, v] of l.matchAll(/(\w+):\s*([\w.]+)/g)) out.set(k, v);
  return out;
}

const words = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !JS_WORDS.has(w));
const isComment = (l: string) => /^\s*(\/\/|#)/.test(l);

export function analyzeChange(diffText: string, getSource: (path: string) => string | null): ChangeResult {
  const parsed = parseDiff(diffText);
  const files: ChangeResult["files"] = [];
  const functions = new Set<string>();
  const signals: Signal[] = [];
  const tokens: string[] = [];

  for (const f of parsed) {
    const src = (getSource(f.path) ?? "").replace(/\r\n/g, "\n").split("\n");
    let added = 0, removed = 0;
    const rem: string[] = [], add: string[] = [];
    for (const h of f.hunks) {
      let oldLine = h.oldStart;
      for (const l of h.lines) {
        if (l.op !== " ") {
          const fn = enclosingFunction(src, oldLine);
          if (fn) functions.add(fn);
          if (!isComment(l.text)) tokens.push(...words(l.text));
          if (l.op === "+") { add.push(l.text); added++; } else { rem.push(l.text); removed++; }
        }
        if (l.op !== "+") oldLine++;
      }
    }
    files.push({ path: f.path, added, removed });
    const r = rem.filter((l) => !isComment(l)), a = add.filter((l) => !isComment(l));
    const count = (ls: string[], re: RegExp) => ls.filter((l) => re.test(l)).length;
    if (count(r, /Math\.(min|max)\(|\b(min|max)\(/) > count(a, /Math\.(min|max)\(|\b(min|max)\(/)) {
      signals.push({ severity: "high", file: f.path, title: "Boundary check removed", detail: "A min/max clamp was deleted, so a value is no longer capped.", keywords: ["cap", "capped", "negative", "exceed"] });
    }
    const before = objectFields(r);
    for (const [k, v] of objectFields(a)) {
      if (before.has(k) && before.get(k) !== v) {
        signals.push({ severity: MONEY.test(k) ? "high" : "medium", file: f.path, title: `Output field "${k}" changed`, detail: `${k} now comes from "${v}" instead of "${before.get(k)}".`, keywords: [k, v, before.get(k)!] });
      }
    }
    if (a.some((l) => /\*\s*quantity|quantity\([^)]*\)\s*\*/.test(l))) {
      signals.push({ severity: "medium", file: f.path, title: "New arithmetic on quantity", detail: "A value is multiplied by the cart quantity with no upper bound.", keywords: ["quantity", "coupon"] });
    }
    if ([...r, ...a].some((l) => MONEY.test(l))) {
      signals.push({ severity: "medium", file: f.path, title: "Monetary calculation changed", detail: "Lines that compute totals, discounts or refunds were edited.", keywords: ["amount", "total"] });
    }
  }
  for (const s of signals) tokens.push(...s.keywords, ...(s.severity === "high" ? s.keywords : []));
  return { parsed, files, functions: [...functions], signals, tokens };
}
```

`lib/engine/impact.ts`:
```ts
import type { ImpactResult, ModuleMap } from "./types";

export function impactOf(changedPaths: string[], map: ModuleMap): ImpactResult {
  const changed = [...new Set(changedPaths.map((p) => map.files(p)).filter((m): m is string => !!m))];
  const unmapped = changedPaths.filter((p) => !map.files(p));
  const depth = new Map(changed.map((m) => [m, 0]));
  const queue = [...changed];
  while (queue.length) {
    const m = queue.shift()!;
    for (const c of map.consumers[m] ?? []) if (!depth.has(c)) { depth.set(c, depth.get(m)! + 1); queue.push(c); }
  }
  return { changed, modules: [...depth].map(([module, d]) => ({ module, depth: d, apis: map.apis?.[module] ?? [] })), unmapped };
}
```

`lib/engine/bugdna.ts`:
```ts
import type { Defect, ImpactResult, Match } from "./types";

const STOP = new Set(["the", "and", "was", "for", "from", "that", "with", "when", "into", "instead", "after", "before", "same", "time", "then", "they", "this", "are", "but", "not", "kept", "alive"]);
const SEVERITY = { critical: 1, high: 0.75, medium: 0.5, low: 0.25 } as const;

export function stem(w: string): string {
  if (w.endsWith("eed")) return w;
  for (const s of ["able", "ing", "ed", "es", "s", "e"]) {
    if (w.endsWith(s) && w.length - s.length >= 3) {
      const base = w.slice(0, -s.length);
      return (s === "ed" || s === "ing") && /([b-df-hj-np-tv-z])\1$/.test(base) ? base.slice(0, -1) : base;
    }
  }
  return w;
}

export const tokenize = (text: string) =>
  String(text).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

export function retrieve({ tokens, impact, defects, minScore = 0.4, topK = 5 }: { tokens: string[]; impact: ImpactResult; defects: Defect[]; minScore?: number; topK?: number }) {
  const verified = defects.filter((d) => d.verified);
  const docs = verified.map((d) => tokenize(`${d.title} ${d.description} ${d.module}`));
  const df = new Map<string, number>();
  for (const doc of docs) for (const t of new Set(doc)) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log((docs.length + 1) / ((df.get(t) ?? 0) + 1)) + 1;
  const vec = (toks: string[]) => { const v = new Map<string, number>(); for (const t of toks) v.set(t, (v.get(t) ?? 0) + idf(t)); return v; };
  const cosine = (a: Map<string, number>, b: Map<string, number>) => {
    let dot = 0, na = 0, nb = 0;
    for (const [t, x] of a) { na += x * x; if (b.has(t)) dot += x * b.get(t)!; }
    for (const [, y] of b) nb += y * y;
    return dot ? dot / Math.sqrt(na * nb) : 0;
  };
  const q = vec(tokenize(tokens.join(" ")));
  const depthOf = new Map(impact.modules.map((m) => [m.module, m.depth]));
  const proximity = (mod: string) => (depthOf.has(mod) ? ([1, 0.7, 0.5][depthOf.get(mod)!] ?? 0.3) : 0);
  const matches: Match[] = verified.map((d, i) => {
    const lexical = cosine(q, vec(docs[i]));
    const score = +(0.5 * lexical + 0.3 * proximity(d.module) + 0.2 * SEVERITY[d.severity]).toFixed(2);
    return { id: d.id, title: d.title, module: d.module, severity: d.severity, tests: d.tests, lexical: +lexical.toFixed(2), score, used: false };
  }).sort((a, b) => b.score - a.score).slice(0, topK);
  for (const m of matches) m.used = m.score >= minScore;
  return { matches, unverifiedSkipped: defects.length - verified.length };
}
```

`lib/engine/testpilot.ts`:
```ts
import type { ImpactResult, Match, RegisteredTest, SelectedTest } from "./types";

export function selectTests(impact: ImpactResult, matches: Match[], registry: RegisteredTest[]): SelectedTest[] {
  const impacted = new Set(impact.modules.map((m) => m.module));
  const guards = new Map<string, string[]>();
  for (const m of matches.filter((x) => x.used)) for (const t of m.tests) guards.set(t, [...(guards.get(t) ?? []), m.id]);
  return registry.map((t) => {
    const reasons: string[] = [];
    if (t.smoke) reasons.push("mandatory smoke");
    const mods = t.modules.filter((m) => impacted.has(m));
    if (mods.length) reasons.push(`covers ${mods.join(", ")}`);
    if (guards.has(t.id)) reasons.push(`guards ${guards.get(t.id)!.join(", ")}`);
    return { ...t, reasons, selected: reasons.length > 0 };
  });
}
```

`lib/engine/decide.ts`:
```ts
import type { ChangeResult, ImpactResult, Match, Policy, RunEvidence, SelectedTest, Verdict, Outcome } from "./types";

const CHANGE_SEV = { high: 0.8, medium: 0.4, low: 0.2 } as const;
const DEFECT_SEV = { critical: 1, high: 0.85, medium: 0.6, low: 0.4 } as const;

export function assess({ change, impact, matches, selection, run, policy }: { change: ChangeResult; impact: ImpactResult; matches: Match[]; selection: SelectedTest[]; run: RunEvidence; policy: Policy }): Verdict {
  const selected = selection.filter((t) => t.selected);
  const outcomes: Outcome[] = selected.map((t) => {
    const cases = run.results.filter((r) => r.testId === t.id);
    const status = cases.length === 0 ? "missing" : cases.some((c) => c.status === "fail") ? "fail" : "pass";
    return { id: t.id, critical: t.critical, status, cases };
  });
  const failed = outcomes.filter((o) => o.status === "fail");
  const missing = outcomes.filter((o) => o.status === "missing");
  const criticalFailed = failed.filter((o) => o.critical);
  const covered = new Set(selected.flatMap((t) => t.modules));
  const uncovered = impact.modules.map((m) => m.module).filter((m) => !covered.has(m));
  const signals: Record<string, number> = {
    tests: criticalFailed.length ? 1 : Math.min(1, failed.length * 0.5),
    change: Math.min(1, change.signals.reduce((s, x) => s + CHANGE_SEV[x.severity], 0) / 2),
    history: matches.filter((m) => m.used).reduce((mx, m) => Math.max(mx, m.score * DEFECT_SEV[m.severity]), 0),
    coverage: impact.modules.length ? uncovered.length / impact.modules.length : 0,
    performance: 0, // not measured in v1
  };
  const parts = Object.entries(policy.weights).map(([key, weight]) => ({ key, weight, signal: +signals[key].toFixed(2), points: Math.round(weight * signals[key]) }));
  const risk = parts.reduce((s, p) => s + p.points, 0);
  const reasons: Verdict["reasons"] = [];
  let decision: Verdict["decision"];
  if (criticalFailed.length) {
    decision = "NO_GO";
    reasons.push({ kind: "Policy", text: `Critical test failed: ${criticalFailed.map((o) => o.id).join(", ")}. This blocks the release whatever the score.` });
  } else if (run.infraError || missing.length || selected.length === 0) {
    decision = "INCOMPLETE";
    reasons.push({ kind: "Evidence", text: run.infraError || (selected.length === 0 ? "No tests were selected." : `No results for: ${missing.map((o) => o.id).join(", ")}`) });
  } else if (risk >= policy.bands.noGo) {
    decision = "NO_GO";
    reasons.push({ kind: "Risk", text: `Risk ${risk} is at or above the blocking threshold ${policy.bands.noGo}.` });
  } else if (risk >= policy.bands.review || failed.length) {
    decision = "REVIEW";
    reasons.push({ kind: "Risk", text: failed.length ? `Non-critical failures: ${failed.map((o) => o.id).join(", ")}.` : `Risk ${risk} is in the review band.` });
  } else {
    decision = "GO";
    reasons.push({ kind: "Policy", text: "All mandatory checks passed and every selected test ran." });
  }
  const top = matches.find((m) => m.used);
  if (top) reasons.push({ kind: "History", text: `Closest past defect ${top.id} (${top.severity}, ${top.module}) scored ${top.score}.` });
  reasons.push({ kind: "Evidence", text: `${outcomes.length - missing.length} of ${outcomes.length} selected tests executed: ${outcomes.filter((o) => o.status === "pass").length} passed, ${failed.length} failed.` });
  if (uncovered.length) reasons.push({ kind: "Coverage", text: `No tests for impacted modules: ${uncovered.join(", ")}.` });
  return { decision, risk, readiness: 100 - risk, parts, outcomes, reasons, uncovered };
}
```

`lib/engine/report.ts`:
```ts
import type { Report } from "./types";

export function toMarkdown(r: Report): string {
  const v = r.verdict;
  return [
    `# Release report: ${r.title}`, "",
    `- Decision: **${v.decision}**`, `- Risk: ${v.risk}/100 (readiness ${v.readiness})`, `- Commit: ${r.commit}`, `- Generated: ${r.generatedAt}`, "",
    "## Reasons", ...v.reasons.map((x) => `- **${x.kind}:** ${x.text}`), "",
    "## Change", ...r.change.files.map((f) => `- ${f.path} (+${f.added} -${f.removed})`),
    `- Functions: ${r.change.functions.join(", ") || "module scope only"}`,
    ...r.change.signals.map((s) => `- [${s.severity}] ${s.title}: ${s.detail}`), "",
    "## Impacted modules", ...r.impact.modules.map((m) => `- ${m.module} (depth ${m.depth})`), "",
    "## Similar past defects", ...r.matches.map((m) => `- ${m.id} ${m.title} (score ${m.score}${m.used ? "" : ", below threshold"})`), "",
    "## Test evidence", "| Test | Critical | Status | Cases |", "|---|---|---|---|",
    ...v.outcomes.map((o) => `| ${o.id} | ${o.critical ? "yes" : "no"} | ${o.status} | ${o.cases.map((c) => `${c.status}: ${c.name}${c.error ? ` (${c.error})` : ""}`).join("<br>")} |`), "",
    "## Risk breakdown", ...v.parts.map((p) => `- ${p.key}: ${p.points}/${p.weight}${p.key === "performance" ? " (not measured in v1)" : ""}`), "",
  ].join("\n");
}
```

- [ ] **Step 4: Gate tests**

`tests/engine/gate.test.ts`:
```ts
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
  it("GO only with full passing evidence", () => expect(assess({ ...quiet, selection: one(true), run: res("pass") }).decision).toBe("GO"));
});
```

- [ ] **Step 5: Run tests**

Run: `npx vitest run tests/engine`
Expected: PASS (9 tests).

- [ ] **Step 6: Commit**

```bash
git add lib/engine tests/engine && git commit -m "Add TypeScript engine with injected inputs and parity tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: `.releaseguard.yml` schema and starter generator

**Files:**
- Create: `lib/config/schema.ts`, `lib/config/starter.ts`
- Test: `tests/config/schema.test.ts`

**Interfaces:**
- Consumes: `ModuleMap`, `RegisteredTest`, `Policy`, `DEFAULT_POLICY` from Task 2.
- Produces:
  - `parseConfig(text: string): { ok: true; config: RepoConfig } | { ok: false; errors: string[] }`
  - `RepoConfig = { testCommand: string; junitPath: string; moduleMap: ModuleMap; tests: RegisteredTest[]; policy: Policy }`
  - `starterConfig(paths: string[]): string` (YAML text from a repo's file list)

- [ ] **Step 1: Failing tests**

`tests/config/schema.test.ts`:
```ts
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
```

Run: `npx vitest run tests/config` → Expected: FAIL (modules missing).

- [ ] **Step 2: Implement**

`lib/config/schema.ts`:
```ts
import YAML from "yaml";
import { z } from "zod";
import { DEFAULT_POLICY, type ModuleMap, type Policy, type RegisteredTest } from "@/lib/engine/types";

const TEST_PATH = /^[\w./-]+$/;
const Schema = z.object({
  version: z.literal(1),
  test_command: z.string().min(1).refine((s) => s.includes("{tests}"), "test_command must contain {tests}"),
  junit_path: z.string().regex(TEST_PATH),
  modules: z.record(z.string().regex(/^[\w-]+$/), z.object({ paths: z.array(z.string().min(1)).min(1), consumers: z.array(z.string()).default([]), apis: z.array(z.string()).default([]) }).strict()),
  tests: z.array(z.object({ file: z.string().regex(TEST_PATH, "test file paths may only contain letters, digits, _ . / -"), modules: z.array(z.string()).min(1), smoke: z.boolean().default(false), critical: z.boolean().default(false) }).strict()),
  policy: z.object({
    weights: z.object({ tests: z.number(), change: z.number(), history: z.number(), coverage: z.number(), performance: z.number() }).strict(),
    bands: z.object({ review: z.number(), no_go: z.number() }).strict(),
  }).strict().optional(),
}).strict();

export interface RepoConfig { testCommand: string; junitPath: string; moduleMap: ModuleMap; tests: RegisteredTest[]; policy: Policy }

// Minimal glob: ** = any depth, * = within one segment.
export function globToRegExp(glob: string): RegExp {
  const re = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "§").replace(/\*/g, "[^/]*").replace(/§/g, ".*");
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
```

`lib/config/starter.ts`:
```ts
import YAML from "yaml";

const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[jt]sx?$|(^|\/)test_[\w-]+\.py$|_test\.py$/;
const SOURCE = /\.(js|jsx|ts|tsx|py|go|rb|java|kt|cs)$/;

export function starterConfig(paths: string[]): string {
  const tests = paths.filter((p) => TEST_FILE.test(p) && /^[\w./-]+$/.test(p));
  const sources = paths.filter((p) => SOURCE.test(p) && !TEST_FILE.test(p));
  // module = first folder under src/ or app/ or lib/, otherwise the top-level folder
  const moduleOf = (p: string) => { const s = p.split("/"); return ["src", "app", "lib"].includes(s[0]) && s.length > 2 ? `${s[0]}/${s[1]}` : s.length > 1 ? s[0] : null; };
  const roots = [...new Set(sources.map(moduleOf).filter((m): m is string => !!m))].sort();
  const name = (root: string) => root.split("/").pop()!.replace(/[^\w-]/g, "-");
  const modules = Object.fromEntries(roots.map((r) => [name(r), { paths: [`${r}/**`], consumers: [] as string[] }]));
  const first = Object.keys(modules)[0] ?? "app";
  if (!roots.length) modules[first] = { paths: ["**"], consumers: [] };
  const isPy = sources.some((p) => p.endsWith(".py"));
  const doc = {
    version: 1,
    test_command: isPy ? "pytest {tests} --junitxml=junit.xml" : "npx jest {tests} --ci --reporters=default --reporters=jest-junit",
    junit_path: "junit.xml",
    modules,
    tests: tests.map((file) => ({ file, modules: [Object.keys(modules).find((m) => file.includes(m)) ?? first], smoke: false, critical: false })),
  };
  return "# Generated by ReleaseGuard. Review module paths, consumers and which tests are smoke/critical.\n" + YAML.stringify(doc);
}
```

- [ ] **Step 3: Run tests** — `npx vitest run tests/config` → Expected: PASS (4 tests).

- [ ] **Step 4: Commit**

```bash
git add lib/config tests/config && git commit -m "Add .releaseguard.yml schema and starter generator

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: JUnit XML parser

**Files:**
- Create: `lib/junit/parse.ts`
- Test: `tests/junit/parse.test.ts`

**Interfaces:**
- Consumes: `TestCaseResult`, `RegisteredTest` from Task 2.
- Produces: `parseJUnit(xml: string, registry: RegisteredTest[]): TestCaseResult[]` (throws `Error("Unreadable JUnit XML")` on malformed input).

- [ ] **Step 1: Failing test**

`tests/junit/parse.test.ts`:
```ts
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
```

Run: `npx vitest run tests/junit` → Expected: FAIL.

- [ ] **Step 2: Implement**

`lib/junit/parse.ts`:
```ts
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
```

- [ ] **Step 3: Run tests** — `npx vitest run tests/junit` → Expected: PASS (4 tests).

- [ ] **Step 4: Commit**

```bash
git add lib/junit tests/junit && git commit -m "Add JUnit XML parser

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Pipeline ports, in-memory fakes, Phase A, Phase B and timeouts

**Files:**
- Create: `lib/pipeline/ports.ts`, `lib/pipeline/fakes.ts`, `lib/pipeline/phase-a.ts`, `lib/pipeline/phase-b.ts`, `lib/pipeline/timeouts.ts`, `lib/github/checks.ts`
- Test: `tests/pipeline/pipeline.test.ts`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `ports.ts` types `GitHubPort`, `StorePort`, `RepoRef`, `AnalysisRow`, `PrFile`, `Deps = { gh: GitHubPort; store: StorePort; appUrl: string; now: () => Date }`
  - `startAnalysis(deps, { repo: RepoRef; prNumber: number; trigger: "webhook" | "manual" }): Promise<AnalysisRow>`
  - `finishAnalysis(deps, { repo: RepoRef; analysisId: string; workflowRunId: number; conclusion: string | null }): Promise<AnalysisRow | null>`
  - `expireStaleAnalyses(deps): Promise<number>`
  - `checkRunOutput(row: AnalysisRow, appUrl: string): { conclusion: string; title: string; summary: string }` (in `lib/github/checks.ts`)
  - `diffFromFiles(files: PrFile[]): string` and `markIncomplete(deps, repo, row, error): Promise<AnalysisRow>` (in `lib/pipeline/phase-a.ts`)

- [ ] **Step 1: Ports**

`lib/pipeline/ports.ts`:
```ts
import type { Decision, Defect } from "@/lib/engine/types";

export interface RepoRef { id: number; installationId: number; fullName: string; defaultBranch: string }
export interface PrFile { filename: string; status: string; patch?: string }
export interface PrInfo { headSha: string; headRef: string; baseRef: string; title: string }
export type AnalysisState = "analysing" | "testing" | "decided" | "incomplete" | "superseded";
export interface AnalysisRow {
  id: string; repoId: number; prNumber: number; headSha: string; title: string; trigger: "webhook" | "manual"; state: AnalysisState;
  stages: Record<string, unknown>; decision: Decision | null; risk: number | null; checkRunId: number | null; workflowRunId: number | null;
  error: string | null; createdAt: Date; decidedAt: Date | null;
}
export interface CheckOutput { conclusion?: string; title: string; summary: string; status: "in_progress" | "completed"; detailsUrl: string }

export interface GitHubPort {
  getPr(repo: RepoRef, prNumber: number): Promise<PrInfo>;
  getPrFiles(repo: RepoRef, prNumber: number): Promise<PrFile[]>;
  getFileText(repo: RepoRef, path: string, ref: string): Promise<string | null>;
  createCheckRun(repo: RepoRef, headSha: string, out: CheckOutput): Promise<number>;
  updateCheckRun(repo: RepoRef, checkRunId: number, out: CheckOutput): Promise<void>;
  dispatchWorkflow(repo: RepoRef, ref: string, inputs: { analysis_id: string; head_sha: string; tests: string }): Promise<void>;
  downloadArtifactFile(repo: RepoRef, runId: number, artifactName: string, fileName: string): Promise<string | null>;
}

export interface StorePort {
  findAnalysis(repoId: number, prNumber: number, headSha: string): Promise<AnalysisRow | null>;
  getAnalysis(id: string): Promise<AnalysisRow | null>;
  insertAnalysis(row: Omit<AnalysisRow, "id" | "createdAt" | "decidedAt">): Promise<AnalysisRow>;
  updateAnalysis(id: string, patch: Partial<AnalysisRow>): Promise<AnalysisRow>;
  supersedeOthers(repoId: number, prNumber: number, keepId: string): Promise<void>;
  listTesting(olderThan: Date): Promise<AnalysisRow[]>;
  verifiedDefects(repoId: number): Promise<Defect[]>;
  repoById(repoId: number): Promise<RepoRef | null>;
}

export interface Deps { gh: GitHubPort; store: StorePort; appUrl: string; now: () => Date }

export const CHECK_NAME = "ReleaseGuard";
export const WORKFLOW_FILE = ".github/workflows/releaseguard.yml";
export const ARTIFACT = "releaseguard-results";
export const RESULTS_TIMEOUT_MS = 30 * 60 * 1000;
```

- [ ] **Step 2: Check run summary builder**

`lib/github/checks.ts`:
```ts
import type { AnalysisRow } from "@/lib/pipeline/ports";
import type { Verdict } from "@/lib/engine/types";

const CONCLUSION = { GO: "success", REVIEW: "neutral", NO_GO: "failure", INCOMPLETE: "action_required" } as const;

export function checkRunOutput(row: AnalysisRow, appUrl: string) {
  const v = row.stages.verdict as Verdict | undefined;
  const decision = row.decision ?? "INCOMPLETE";
  const lines = [
    `**${decision}**${row.risk !== null ? ` · risk ${row.risk}/100` : ""}`, "",
    ...(v?.reasons ?? [{ kind: "Evidence", text: row.error ?? "Analysis did not finish." }]).map((r) => `- **${r.kind}:** ${r.text}`), "",
    ...(v ? ["| Test | Critical | Result |", "|---|---|---|", ...v.outcomes.map((o) => `| \`${o.id}\` | ${o.critical ? "yes" : "no"} | ${o.status} |`), ""] : []),
    `[Open the full analysis](${appUrl}/app/analyses/${row.id})`,
  ];
  return { conclusion: CONCLUSION[decision], title: `ReleaseGuard: ${decision}`, summary: lines.join("\n") };
}
```

- [ ] **Step 3: Fakes for tests**

`lib/pipeline/fakes.ts`:
```ts
import { randomUUID } from "node:crypto";
import type { AnalysisRow, CheckOutput, GitHubPort, PrFile, PrInfo, RepoRef, StorePort } from "./ports";
import type { Defect } from "@/lib/engine/types";

export class FakeGitHub implements GitHubPort {
  files = new Map<string, string>(); // `${ref}:${path}` -> text
  pr: PrInfo = { headSha: "abc1234", headRef: "feature", baseRef: "main", title: "Test PR" };
  prFiles: PrFile[] = [];
  checks: { id: number; out: CheckOutput }[] = [];
  dispatched: { ref: string; inputs: Record<string, string> }[] = [];
  artifact: string | null = null;
  failDispatch = false;
  async getPr() { return this.pr; }
  async getPrFiles() { return this.prFiles; }
  async getFileText(_r: RepoRef, path: string, ref: string) { return this.files.get(`${ref}:${path}`) ?? null; }
  async createCheckRun(_r: RepoRef, _sha: string, out: CheckOutput) { const id = this.checks.length + 1; this.checks.push({ id, out }); return id; }
  async updateCheckRun(_r: RepoRef, id: number, out: CheckOutput) { this.checks.push({ id, out }); }
  async dispatchWorkflow(_r: RepoRef, ref: string, inputs: Record<string, string>) { if (this.failDispatch) throw new Error("workflow not found"); this.dispatched.push({ ref, inputs }); }
  async downloadArtifactFile() { return this.artifact; }
}

export class FakeStore implements StorePort {
  rows = new Map<string, AnalysisRow>();
  defects: Defect[] = [];
  repo: RepoRef = { id: 1, installationId: 9, fullName: "acme/shop", defaultBranch: "main" };
  async findAnalysis(repoId: number, prNumber: number, headSha: string) { return [...this.rows.values()].find((r) => r.repoId === repoId && r.prNumber === prNumber && r.headSha === headSha) ?? null; }
  async getAnalysis(id: string) { return this.rows.get(id) ?? null; }
  async insertAnalysis(row: Omit<AnalysisRow, "id" | "createdAt" | "decidedAt">) { const r = { ...row, id: randomUUID(), createdAt: new Date(), decidedAt: null }; this.rows.set(r.id, r); return r; }
  async updateAnalysis(id: string, patch: Partial<AnalysisRow>) { const r = { ...this.rows.get(id)!, ...patch }; this.rows.set(id, r); return r; }
  async supersedeOthers(repoId: number, prNumber: number, keepId: string) { for (const r of this.rows.values()) if (r.repoId === repoId && r.prNumber === prNumber && r.id !== keepId && (r.state === "analysing" || r.state === "testing")) r.state = "superseded"; }
  async listTesting(olderThan: Date) { return [...this.rows.values()].filter((r) => r.state === "testing" && r.createdAt < olderThan); }
  async verifiedDefects() { return this.defects.filter((d) => d.verified); }
  async repoById() { return this.repo; }
}
```

- [ ] **Step 4: Failing pipeline tests**

`tests/pipeline/pipeline.test.ts`:
```ts
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FakeGitHub, FakeStore } from "@/lib/pipeline/fakes";
import { startAnalysis, diffFromFiles } from "@/lib/pipeline/phase-a";
import { finishAnalysis } from "@/lib/pipeline/phase-b";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

const demo = path.join(__dirname, "../../demo");
const CONFIG = `version: 1
test_command: "node --test --test-reporter=junit --test-reporter-destination=junit.xml {tests}"
junit_path: junit.xml
modules:
  checkout: { paths: ["checkout/**"], consumers: [payments, orders, inventory] }
  payments: { paths: ["payments.js"], consumers: [refunds] }
  orders: { paths: ["orders.js"], consumers: [refunds] }
  inventory: { paths: ["inventory.js"] }
  refunds: { paths: ["refunds.js"] }
  cart: { paths: ["cart.js", "money.js"], consumers: [checkout] }
tests:
  - { file: tests/smoke-checkout.test.js, modules: [checkout], smoke: true, critical: true }
  - { file: tests/refunds-never-exceed-charge.test.js, modules: [refunds], critical: true }
  - { file: tests/cart-quantity-limit.test.js, modules: [cart] }
`;
// Turn the demo's unified diff into GitHub "PR files" (patch = hunks only)
const prFilesFromDiff = (text: string) => [{ filename: "checkout/pricing.js", status: "modified", patch: text.slice(text.indexOf("@@")) }];

let gh: FakeGitHub, store: FakeStore;
const deps = () => ({ gh, store, appUrl: "https://rg.test", now: () => new Date() });
beforeEach(() => {
  gh = new FakeGitHub(); store = new FakeStore();
  gh.files.set("main:.releaseguard.yml", CONFIG);
  gh.files.set(`main:${WORKFLOW_FILE}`, "name: ReleaseGuard");
  gh.files.set("main:checkout/pricing.js", fs.readFileSync(path.join(demo, "primeshop/baseline/checkout/pricing.js"), "utf8"));
  gh.prFiles = prFilesFromDiff(fs.readFileSync(path.join(demo, "scenarios/pr-142.diff"), "utf8"));
});

describe("diffFromFiles", () => {
  it("rebuilds a unified diff and skips files without a patch", () => {
    const d = diffFromFiles([{ filename: "a.js", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" }, { filename: "img.png", status: "added" }]);
    expect(d).toBe("diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-a\n+b\n");
  });
});

describe("Phase A", () => {
  it("analyses, opens an in-progress check and dispatches only registered tests", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.state).toBe("testing");
    expect(gh.checks[0].out.status).toBe("in_progress");
    expect(gh.dispatched[0]).toEqual({ ref: "feature", inputs: { analysis_id: row.id, head_sha: "abc1234", tests: "tests/smoke-checkout.test.js tests/refunds-never-exceed-charge.test.js" } });
  });
  it("is idempotent for the same head SHA", async () => {
    const a = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    const b = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(b.id).toBe(a.id);
    expect(gh.dispatched).toHaveLength(1);
  });
  it("supersedes the analysis of an older commit", async () => {
    const a = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.pr = { ...gh.pr, headSha: "def5678" };
    await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect((await store.getAnalysis(a.id))!.state).toBe("superseded");
  });
  it("INCOMPLETE when the config is missing", async () => {
    gh.files.delete("main:.releaseguard.yml");
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect([row.state, row.decision]).toEqual(["incomplete", "INCOMPLETE"]);
    expect(gh.checks.at(-1)!.out.conclusion).toBe("action_required");
  });
  it("INCOMPLETE when the workflow cannot be dispatched", async () => {
    gh.failDispatch = true;
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect(row.decision).toBe("INCOMPLETE");
    expect(row.error).toMatch(/could not start tests/);
  });
});

describe("Phase B", () => {
  const junit = (refundsFails: boolean) => `<testsuites>
    <testcase name="checkout charges subtotal" file="/w/tests/smoke-checkout.test.js" time="0.01"/>
    <testcase name="refund never exceeds charge" file="/w/tests/refunds-never-exceed-charge.test.js" time="0.01">${refundsFails ? '<failure message="refund 90.00 exceeds captured charge 36.00"/>' : ""}</testcase>
  </testsuites>`;
  it("NO_GO when a critical test fails, and completes the check as failure", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(true);
    const done = await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "failure" });
    expect(done!.decision).toBe("NO_GO");
    expect(gh.checks.at(-1)!.out).toMatchObject({ status: "completed", conclusion: "failure" });
  });
  it("GO when every selected test passes", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    gh.artifact = junit(false);
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success" }))!.decision).not.toBe("INCOMPLETE");
  });
  it("INCOMPLETE when the artifact is missing", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    expect((await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "failure" }))!.decision).toBe("INCOMPLETE");
  });
  it("ignores runs for superseded analyses", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    await store.updateAnalysis(row.id, { state: "superseded" });
    expect(await finishAnalysis(deps(), { repo: store.repo, analysisId: row.id, workflowRunId: 77, conclusion: "success" })).toBeNull();
  });
});

describe("timeouts", () => {
  it("marks analyses stuck in testing as INCOMPLETE", async () => {
    const row = await startAnalysis(deps(), { repo: store.repo, prNumber: 142, trigger: "webhook" });
    await store.updateAnalysis(row.id, { createdAt: new Date(Date.now() - 31 * 60 * 1000) });
    expect(await expireStaleAnalyses(deps())).toBe(1);
    expect((await store.getAnalysis(row.id))!).toMatchObject({ state: "incomplete", decision: "INCOMPLETE" });
  });
});
```

Run: `npx vitest run tests/pipeline` → Expected: FAIL (phase modules missing).

- [ ] **Step 5: Implement Phase A**

`lib/pipeline/phase-a.ts`:
```ts
import { analyzeChange } from "@/lib/engine/changeiq";
import { impactOf } from "@/lib/engine/impact";
import { retrieve } from "@/lib/engine/bugdna";
import { selectTests } from "@/lib/engine/testpilot";
import { parseConfig } from "@/lib/config/schema";
import { checkRunOutput } from "@/lib/github/checks";
import { CHECK_NAME, WORKFLOW_FILE, type AnalysisRow, type Deps, type PrFile, type RepoRef } from "./ports";

export function diffFromFiles(files: PrFile[]): string {
  return files.filter((f) => f.patch).map((f) => `diff --git a/${f.filename} b/${f.filename}\n--- a/${f.filename}\n+++ b/${f.filename}\n${f.patch}\n`).join("");
}

export async function markIncomplete(deps: Deps, repo: RepoRef, row: AnalysisRow, error: string): Promise<AnalysisRow> {
  const done = await deps.store.updateAnalysis(row.id, { state: "incomplete", decision: "INCOMPLETE", error, decidedAt: deps.now() });
  if (done.checkRunId) {
    const out = checkRunOutput(done, deps.appUrl);
    await deps.gh.updateCheckRun(repo, done.checkRunId, { ...out, status: "completed", detailsUrl: `${deps.appUrl}/app/analyses/${done.id}` });
  }
  return done;
}

export async function startAnalysis(deps: Deps, { repo, prNumber, trigger }: { repo: RepoRef; prNumber: number; trigger: "webhook" | "manual" }): Promise<AnalysisRow> {
  const pr = await deps.gh.getPr(repo, prNumber);
  const existing = await deps.store.findAnalysis(repo.id, prNumber, pr.headSha);
  if (existing && existing.state !== "superseded") return existing; // duplicate event for the same commit

  let row = await deps.store.insertAnalysis({ repoId: repo.id, prNumber, headSha: pr.headSha, title: pr.title, trigger, state: "analysing", stages: {}, decision: null, risk: null, checkRunId: null, workflowRunId: null, error: null });
  await deps.store.supersedeOthers(repo.id, prNumber, row.id);
  const detailsUrl = `${deps.appUrl}/app/analyses/${row.id}`;
  const checkRunId = await deps.gh.createCheckRun(repo, pr.headSha, { status: "in_progress", title: `${CHECK_NAME}: analysing`, summary: "Reading the change and selecting tests.", detailsUrl });
  row = await deps.store.updateAnalysis(row.id, { checkRunId });

  try {
    // Config always comes from the default branch so a PR cannot change its own gate.
    const configText = await deps.gh.getFileText(repo, ".releaseguard.yml", repo.defaultBranch);
    if (!configText) return await markIncomplete(deps, repo, row, `No .releaseguard.yml on ${repo.defaultBranch}. Open the setup page to add one.`);
    const parsed = parseConfig(configText);
    if (!parsed.ok) return await markIncomplete(deps, repo, row, `Invalid .releaseguard.yml: ${parsed.errors.join("; ")}`);
    const cfg = parsed.config;
    if (!(await deps.gh.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch))) return await markIncomplete(deps, repo, row, `could not start tests: ${WORKFLOW_FILE} is missing on ${repo.defaultBranch}.`);

    const files = await deps.gh.getPrFiles(repo, prNumber);
    const diff = diffFromFiles(files);
    if (!diff) return await markIncomplete(deps, repo, row, "The pull request has no text changes to analyse.");
    const sources = new Map<string, string | null>();
    for (const f of files.filter((x) => x.patch && x.status !== "added").slice(0, 30)) sources.set(f.filename, await deps.gh.getFileText(repo, f.filename, pr.baseRef));
    const change = analyzeChange(diff, (p) => sources.get(p) ?? null);
    const impact = impactOf(change.files.map((f) => f.path), cfg.moduleMap);
    const { matches, unverifiedSkipped } = retrieve({ tokens: change.tokens, impact, defects: await deps.store.verifiedDefects(repo.id) });
    const selection = selectTests(impact, matches, cfg.tests);
    const selected = selection.filter((t) => t.selected);
    const stages = { change: { files: change.files, functions: change.functions, signals: change.signals }, impact, bugdna: { matches, unverifiedSkipped }, selection, policy: cfg.policy, tokens: change.tokens };
    row = await deps.store.updateAnalysis(row.id, { stages });
    if (!selected.length) return await markIncomplete(deps, repo, row, "No registered tests cover this change. Add tests for the impacted modules to .releaseguard.yml.");

    try {
      await deps.gh.dispatchWorkflow(repo, pr.headRef, { analysis_id: row.id, head_sha: pr.headSha, tests: selected.map((t) => t.file).join(" ") });
    } catch (e) {
      return await markIncomplete(deps, repo, row, `could not start tests: ${(e as Error).message}`);
    }
    await deps.gh.updateCheckRun(repo, checkRunId, { status: "in_progress", title: `${CHECK_NAME}: running ${selected.length} tests`, summary: selected.map((t) => `- \`${t.file}\` (${t.reasons.join(", ")})`).join("\n"), detailsUrl });
    return await deps.store.updateAnalysis(row.id, { state: "testing" });
  } catch (e) {
    return await markIncomplete(deps, repo, row, `Analysis failed: ${(e as Error).message}`);
  }
}
```

- [ ] **Step 6: Implement Phase B and timeouts**

`lib/pipeline/phase-b.ts`:
```ts
import { assess } from "@/lib/engine/decide";
import { parseJUnit } from "@/lib/junit/parse";
import { parseConfig } from "@/lib/config/schema";
import { checkRunOutput } from "@/lib/github/checks";
import { markIncomplete } from "./phase-a";
import { ARTIFACT, type AnalysisRow, type Deps, type RepoRef } from "./ports";
import type { ChangeResult, ImpactResult, Match, Policy, SelectedTest } from "@/lib/engine/types";

export async function finishAnalysis(deps: Deps, { repo, analysisId, workflowRunId }: { repo: RepoRef; analysisId: string; workflowRunId: number; conclusion: string | null }): Promise<AnalysisRow | null> {
  let row = await deps.store.getAnalysis(analysisId);
  if (!row || row.repoId !== repo.id || row.state !== "testing") return null; // superseded, finished or not ours
  row = await deps.store.updateAnalysis(row.id, { workflowRunId });
  const s = row.stages as { change: ChangeResult; impact: ImpactResult; bugdna: { matches: Match[] }; selection: SelectedTest[]; policy: Policy };
  const cfgText = await deps.gh.getFileText(repo, ".releaseguard.yml", repo.defaultBranch);
  const cfg = cfgText ? parseConfig(cfgText) : null;
  if (!cfg?.ok) return markIncomplete(deps, repo, row, "The .releaseguard.yml changed or became invalid while tests were running.");

  const xml = await deps.gh.downloadArtifactFile(repo, workflowRunId, ARTIFACT, cfg.config.junitPath);
  if (!xml) return markIncomplete(deps, repo, row, `No ${ARTIFACT} artifact with ${cfg.config.junitPath} was uploaded by the workflow run.`);
  let results;
  try { results = parseJUnit(xml, s.selection); } catch (e) { return markIncomplete(deps, repo, row, (e as Error).message); }

  const verdict = assess({ change: { ...s.change, parsed: [], tokens: [] }, impact: s.impact, matches: s.bugdna.matches, selection: s.selection, run: { results }, policy: s.policy });
  row = await deps.store.updateAnalysis(row.id, { state: verdict.decision === "INCOMPLETE" ? "incomplete" : "decided", decision: verdict.decision, risk: verdict.risk, stages: { ...row.stages, results, verdict }, decidedAt: deps.now() });
  if (row.checkRunId) await deps.gh.updateCheckRun(repo, row.checkRunId, { ...checkRunOutput(row, deps.appUrl), status: "completed", detailsUrl: `${deps.appUrl}/app/analyses/${row.id}` });
  return row;
}
```

`lib/pipeline/timeouts.ts`:
```ts
import { markIncomplete } from "./phase-a";
import { RESULTS_TIMEOUT_MS, type Deps } from "./ports";

export async function expireStaleAnalyses(deps: Deps): Promise<number> {
  const stale = await deps.store.listTesting(new Date(deps.now().getTime() - RESULTS_TIMEOUT_MS));
  for (const row of stale) {
    const repo = await deps.store.repoById(row.repoId);
    if (repo) await markIncomplete(deps, repo, row, "No test results received within 30 minutes.");
  }
  return stale.length;
}
```

- [ ] **Step 7: Run tests** — `npx vitest run tests/pipeline` → Expected: PASS (11 tests). Fix only implementation code if a test fails.

- [ ] **Step 8: Commit**

```bash
git add lib/pipeline lib/github/checks.ts tests/pipeline && git commit -m "Add webhook-driven analysis pipeline with in-memory fakes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Database schema, client and store adapter

**Files:**
- Create: `lib/db/schema.ts`, `lib/db/client.ts`, `lib/db/queries.ts`, `drizzle.config.ts`, `drizzle/` (generated)
- Test: `tests/db/scoping.test.ts`

**Interfaces:**
- Consumes: `StorePort`, `AnalysisRow`, `RepoRef` (Task 5), `Defect` (Task 2).
- Produces:
  - `db` (Drizzle Neon client), tables `users, installations, userInstallations, repos, analyses, defects, webhookDeliveries`
  - `dbStore: StorePort`
  - `reposForUser(userId: number)`, `repoForUser(userId: number, repoId: number)`, `analysisForUser(userId: number, analysisId: string)`, `analysesForRepo(repoId: number)`, `defectsForRepo(repoId: number)`
  - `upsertUser(gh: { id: number; login: string; name: string | null; avatar_url: string }): Promise<number>`
  - `linkUserInstallations(userId: number, installations: { id: number; account: string }[]): Promise<void>`
  - `upsertInstallationRepos(installationId: number, account: string, repos: { id: number; full_name: string; default_branch: string }[]): Promise<void>`
  - `removeInstallation(installationId: number)`, `removeRepos(githubRepoIds: number[])`
  - `repoByFullName(fullName: string): Promise<RepoRef | null>`
  - `recordDelivery(deliveryId: string, event: string): Promise<boolean>` (false if already seen)
  - `insertDefects(repoId: number, rows: NewDefect[])`, `verifyDefect(repoId: number, defectId: number, userLogin: string)`

- [ ] **Step 1: Schema**

`lib/db/schema.ts`:
```ts
import { pgTable, serial, integer, bigint, text, timestamp, jsonb, uuid, primaryKey, uniqueIndex, boolean } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  githubId: bigint("github_id", { mode: "number" }).notNull().unique(),
  login: text("login").notNull(), name: text("name"), avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const installations = pgTable("installations", {
  id: serial("id").primaryKey(),
  githubInstallationId: bigint("github_installation_id", { mode: "number" }).notNull().unique(),
  accountLogin: text("account_login").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const userInstallations = pgTable("user_installations", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  installationId: integer("installation_id").notNull().references(() => installations.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.installationId] })]);
export const repos = pgTable("repos", {
  id: serial("id").primaryKey(),
  installationId: integer("installation_id").notNull().references(() => installations.id, { onDelete: "cascade" }),
  githubRepoId: bigint("github_repo_id", { mode: "number" }).notNull().unique(),
  fullName: text("full_name").notNull(), defaultBranch: text("default_branch").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export const analyses = pgTable("analyses", {
  id: uuid("id").defaultRandom().primaryKey(),
  repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
  prNumber: integer("pr_number").notNull(), headSha: text("head_sha").notNull(), title: text("title").notNull(),
  trigger: text("trigger").$type<"webhook" | "manual">().notNull(),
  state: text("state").$type<"analysing" | "testing" | "decided" | "incomplete" | "superseded">().notNull(),
  stages: jsonb("stages").$type<Record<string, unknown>>().notNull().default({}),
  decision: text("decision").$type<"GO" | "REVIEW" | "NO_GO" | "INCOMPLETE">(),
  risk: integer("risk"), checkRunId: bigint("check_run_id", { mode: "number" }), workflowRunId: bigint("workflow_run_id", { mode: "number" }),
  error: text("error"), createdAt: timestamp("created_at").defaultNow().notNull(), decidedAt: timestamp("decided_at"),
}, (t) => [uniqueIndex("analyses_repo_pr_sha").on(t.repoId, t.prNumber, t.headSha)]);
export const defects = pgTable("defects", {
  id: serial("id").primaryKey(),
  repoId: integer("repo_id").notNull().references(() => repos.id, { onDelete: "cascade" }),
  source: text("source").$type<"github_issue" | "upload">().notNull(), externalRef: text("external_ref"),
  title: text("title").notNull(), description: text("description").notNull().default(""),
  module: text("module").notNull(), severity: text("severity").$type<"critical" | "high" | "medium" | "low">().notNull(),
  tests: text("tests").array().notNull().default([]),
  verified: boolean("verified").notNull().default(false), verifiedBy: text("verified_by"), verifiedAt: timestamp("verified_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [uniqueIndex("defects_repo_ref").on(t.repoId, t.externalRef)]);
export const webhookDeliveries = pgTable("webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(), event: text("event").notNull(), receivedAt: timestamp("received_at").defaultNow().notNull(),
});
```

`lib/db/client.ts`:
```ts
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
export const db = drizzle(neon(url ?? "postgres://placeholder@localhost/none"), { schema });
export const hasDatabase = Boolean(url);
```

`drizzle.config.ts`:
```ts
import { defineConfig } from "drizzle-kit";
export default defineConfig({ schema: "./lib/db/schema.ts", out: "./drizzle", dialect: "postgresql", dbCredentials: { url: process.env.DATABASE_URL! } });
```

- [ ] **Step 2: Queries and store adapter**

`lib/db/queries.ts`:
```ts
import { and, desc, eq, inArray, lt, ne, or } from "drizzle-orm";
import { db } from "./client";
import { analyses, defects, installations, repos, userInstallations, users, webhookDeliveries } from "./schema";
import type { AnalysisRow, RepoRef, StorePort } from "@/lib/pipeline/ports";
import type { Defect } from "@/lib/engine/types";

type RepoRow = typeof repos.$inferSelect & { githubInstallationId: number };
const toRepoRef = (r: RepoRow): RepoRef => ({ id: r.id, installationId: r.githubInstallationId, fullName: r.fullName, defaultBranch: r.defaultBranch });
const repoSelect = { id: repos.id, installationId: repos.installationId, githubRepoId: repos.githubRepoId, fullName: repos.fullName, defaultBranch: repos.defaultBranch, updatedAt: repos.updatedAt, githubInstallationId: installations.githubInstallationId };
const toRow = (r: typeof analyses.$inferSelect): AnalysisRow => r as unknown as AnalysisRow;

export async function upsertUser(gh: { id: number; login: string; name: string | null; avatar_url: string }): Promise<number> {
  const [u] = await db.insert(users).values({ githubId: gh.id, login: gh.login, name: gh.name, avatarUrl: gh.avatar_url })
    .onConflictDoUpdate({ target: users.githubId, set: { login: gh.login, name: gh.name, avatarUrl: gh.avatar_url } }).returning({ id: users.id });
  return u.id;
}

async function upsertInstallation(githubInstallationId: number, account: string): Promise<number> {
  const [i] = await db.insert(installations).values({ githubInstallationId, accountLogin: account })
    .onConflictDoUpdate({ target: installations.githubInstallationId, set: { accountLogin: account } }).returning({ id: installations.id });
  return i.id;
}

// Replaces the user's installation links with exactly what GitHub says they can access now.
export async function linkUserInstallations(userId: number, list: { id: number; account: string }[]) {
  await db.delete(userInstallations).where(eq(userInstallations.userId, userId));
  for (const inst of list) {
    const installationId = await upsertInstallation(inst.id, inst.account);
    await db.insert(userInstallations).values({ userId, installationId }).onConflictDoNothing();
  }
}

export async function upsertInstallationRepos(githubInstallationId: number, account: string, list: { id: number; full_name: string; default_branch: string }[]) {
  const installationId = await upsertInstallation(githubInstallationId, account);
  for (const r of list) {
    await db.insert(repos).values({ installationId, githubRepoId: r.id, fullName: r.full_name, defaultBranch: r.default_branch })
      .onConflictDoUpdate({ target: repos.githubRepoId, set: { installationId, fullName: r.full_name, defaultBranch: r.default_branch, updatedAt: new Date() } });
  }
}
export const removeInstallation = (githubInstallationId: number) => db.delete(installations).where(eq(installations.githubInstallationId, githubInstallationId));
export const removeRepos = (ids: number[]) => (ids.length ? db.delete(repos).where(inArray(repos.githubRepoId, ids)) : Promise.resolve());

export async function repoByFullName(fullName: string): Promise<RepoRef | null> {
  const [r] = await db.select(repoSelect).from(repos).innerJoin(installations, eq(repos.installationId, installations.id)).where(eq(repos.fullName, fullName));
  return r ? toRepoRef(r) : null;
}

// --- user-scoped reads (every dashboard query goes through these) ---
const userRepoFilter = (userId: number) =>
  inArray(repos.installationId, db.select({ id: userInstallations.installationId }).from(userInstallations).where(eq(userInstallations.userId, userId)));
export const reposForUser = (userId: number) =>
  db.select(repoSelect).from(repos).innerJoin(installations, eq(repos.installationId, installations.id)).where(userRepoFilter(userId)).orderBy(repos.fullName);
export async function repoForUser(userId: number, repoId: number) {
  const [r] = await db.select(repoSelect).from(repos).innerJoin(installations, eq(repos.installationId, installations.id)).where(and(eq(repos.id, repoId), userRepoFilter(userId)));
  return r ? toRepoRef(r) : null;
}
export async function analysisForUser(userId: number, analysisId: string) {
  const [a] = await db.select().from(analyses).where(and(eq(analyses.id, analysisId), inArray(analyses.repoId, db.select({ id: repos.id }).from(repos).where(userRepoFilter(userId)))));
  return a ? toRow(a) : null;
}
export const analysesForRepo = (repoId: number) => db.select().from(analyses).where(eq(analyses.repoId, repoId)).orderBy(desc(analyses.createdAt)).limit(50);
export const defectsForRepo = (repoId: number) => db.select().from(defects).where(eq(defects.repoId, repoId)).orderBy(desc(defects.createdAt));

export async function recordDelivery(deliveryId: string, event: string): Promise<boolean> {
  const r = await db.insert(webhookDeliveries).values({ deliveryId, event }).onConflictDoNothing().returning({ id: webhookDeliveries.deliveryId });
  return r.length > 0;
}

export type NewDefect = Omit<typeof defects.$inferInsert, "id" | "repoId" | "createdAt" | "verified" | "verifiedBy" | "verifiedAt">;
export const insertDefects = (repoId: number, rows: NewDefect[]) =>
  rows.length ? db.insert(defects).values(rows.map((r) => ({ ...r, repoId }))).onConflictDoNothing() : Promise.resolve();
export const verifyDefect = (repoId: number, defectId: number, login: string) =>
  db.update(defects).set({ verified: true, verifiedBy: login, verifiedAt: new Date() }).where(and(eq(defects.id, defectId), eq(defects.repoId, repoId)));

export const dbStore: StorePort = {
  async findAnalysis(repoId, prNumber, headSha) {
    const [a] = await db.select().from(analyses).where(and(eq(analyses.repoId, repoId), eq(analyses.prNumber, prNumber), eq(analyses.headSha, headSha)));
    return a ? toRow(a) : null;
  },
  async getAnalysis(id) { const [a] = await db.select().from(analyses).where(eq(analyses.id, id)); return a ? toRow(a) : null; },
  async insertAnalysis(row) {
    const [a] = await db.insert(analyses).values(row).onConflictDoUpdate({ target: [analyses.repoId, analyses.prNumber, analyses.headSha], set: { state: row.state, stages: {}, decision: null, risk: null, error: null, title: row.title } }).returning();
    return toRow(a);
  },
  async updateAnalysis(id, patch) { const [a] = await db.update(analyses).set(patch as Partial<typeof analyses.$inferInsert>).where(eq(analyses.id, id)).returning(); return toRow(a); },
  async supersedeOthers(repoId, prNumber, keepId) {
    await db.update(analyses).set({ state: "superseded" }).where(and(eq(analyses.repoId, repoId), eq(analyses.prNumber, prNumber), ne(analyses.id, keepId), or(eq(analyses.state, "analysing"), eq(analyses.state, "testing"))));
  },
  async listTesting(olderThan) { return (await db.select().from(analyses).where(and(eq(analyses.state, "testing"), lt(analyses.createdAt, olderThan)))).map(toRow); },
  async verifiedDefects(repoId) {
    const rows = await db.select().from(defects).where(and(eq(defects.repoId, repoId), eq(defects.verified, true)));
    return rows.map((d): Defect => ({ id: d.externalRef ?? `DEF-${d.id}`, module: d.module, severity: d.severity, verified: true, title: d.title, description: d.description, tests: d.tests }));
  },
  async repoById(repoId) {
    const [r] = await db.select(repoSelect).from(repos).innerJoin(installations, eq(repos.installationId, installations.id)).where(eq(repos.id, repoId));
    return r ? toRepoRef(r) : null;
  },
};
```

- [ ] **Step 3: Scoping test (SQL shape, no database needed)**

`tests/db/scoping.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { reposForUser } from "@/lib/db/queries";

describe("user scoping", () => {
  it("repo listing is filtered through user_installations", () => {
    const { sql, params } = reposForUser(42).toSQL();
    expect(sql).toContain('"user_installations"');
    expect(sql).toContain('"user_installations"."user_id" = $1');
    expect(params).toContain(42);
  });
});
```

- [ ] **Step 4: Generate the migration and run tests**

Run: `npx drizzle-kit generate --name init` → creates `drizzle/0000_init.sql`.
Run: `npx vitest run tests/db` → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/db drizzle drizzle.config.ts tests/db && git commit -m "Add Neon schema, migrations and user-scoped queries

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: GitHub App adapter

**Files:**
- Create: `lib/github/app.ts`, `lib/github/client.ts`
- Test: `tests/github/client.test.ts`

**Interfaces:**
- Consumes: `GitHubPort`, `RepoRef`, `CHECK_NAME`, `WORKFLOW_FILE` (Task 5).
- Produces:
  - `githubApp(): App` (from `@octokit/app`, memoised, reads env)
  - `githubPort: GitHubPort`
  - `extractFromZip(zip: ArrayBuffer, fileName: string): Promise<string | null>`
  - `openSetupPr(repo: RepoRef, files: Record<string, string>): Promise<string>` (returns PR URL)
  - `listClosedBugIssues(repo: RepoRef): Promise<{ number: number; title: string; body: string; labels: string[] }[]>`
  - `listRepoPaths(repo: RepoRef): Promise<string[]>` (default-branch tree, max 5000 entries)

- [ ] **Step 1: Failing test for the pure part**

`tests/github/client.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { extractFromZip } from "@/lib/github/client";

describe("extractFromZip", () => {
  it("returns the named file, matching by basename", async () => {
    const zip = new JSZip();
    zip.file("junit.xml", "<testsuites/>");
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    expect(await extractFromZip(buf, "reports/junit.xml")).toBe("<testsuites/>");
    expect(await extractFromZip(buf, "other.xml")).toBeNull();
  });
});
```

Run: `npx vitest run tests/github` → Expected: FAIL.

- [ ] **Step 2: Implement**

`lib/github/app.ts`:
```ts
import { App } from "@octokit/app";

let app: App | null = null;
export function githubApp(): App {
  if (!app) {
    const { GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET } = process.env;
    if (!GITHUB_APP_ID || !GITHUB_APP_PRIVATE_KEY || !GITHUB_WEBHOOK_SECRET || !GITHUB_APP_CLIENT_ID || !GITHUB_APP_CLIENT_SECRET) throw new Error("GitHub App environment variables are not set");
    app = new App({
      appId: GITHUB_APP_ID,
      privateKey: GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"), // Vercel stores multi-line keys with escaped newlines
      webhooks: { secret: GITHUB_WEBHOOK_SECRET },
      oauth: { clientId: GITHUB_APP_CLIENT_ID, clientSecret: GITHUB_APP_CLIENT_SECRET },
    });
  }
  return app;
}
```

`lib/github/client.ts`:
```ts
import JSZip from "jszip";
import { githubApp } from "./app";
import { WORKFLOW_FILE, type GitHubPort, type RepoRef } from "@/lib/pipeline/ports";

const split = (repo: RepoRef) => { const [owner, name] = repo.fullName.split("/"); return { owner, repo: name }; };
const kit = (repo: RepoRef) => githubApp().getInstallationOctokit(repo.installationId);
const isNotFound = (e: unknown) => (e as { status?: number }).status === 404;

export async function extractFromZip(zip: ArrayBuffer, fileName: string): Promise<string | null> {
  const archive = await JSZip.loadAsync(zip);
  const base = fileName.split("/").pop()!;
  const entry = archive.file(fileName) ?? Object.values(archive.files).find((f) => !f.dir && f.name.split("/").pop() === base);
  return entry ? entry.async("string") : null;
}

export const githubPort: GitHubPort = {
  async getPr(repo, prNumber) {
    const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/pulls/{pull_number}", { ...split(repo), pull_number: prNumber });
    return { headSha: data.head.sha, headRef: data.head.ref, baseRef: data.base.ref, title: data.title };
  },
  async getPrFiles(repo, prNumber) {
    const o = await kit(repo);
    const files = await o.paginate("GET /repos/{owner}/{repo}/pulls/{pull_number}/files", { ...split(repo), pull_number: prNumber, per_page: 100 });
    return files.map((f) => ({ filename: f.filename, status: f.status, patch: f.patch }));
  },
  async getFileText(repo, path, ref) {
    try {
      const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/contents/{path}", { ...split(repo), path, ref });
      if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
      return Buffer.from(data.content, "base64").toString("utf8");
    } catch (e) { if (isNotFound(e)) return null; throw e; }
  },
  async createCheckRun(repo, headSha, out) {
    const { data } = await (await kit(repo)).request("POST /repos/{owner}/{repo}/check-runs", { ...split(repo), name: "ReleaseGuard", head_sha: headSha, status: out.status, details_url: out.detailsUrl, output: { title: out.title, summary: out.summary } });
    return data.id;
  },
  async updateCheckRun(repo, checkRunId, out) {
    await (await kit(repo)).request("PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}", {
      ...split(repo), check_run_id: checkRunId, status: out.status, details_url: out.detailsUrl, output: { title: out.title, summary: out.summary },
      ...(out.status === "completed" ? { conclusion: out.conclusion as "success", completed_at: new Date().toISOString() } : {}),
    });
  },
  async dispatchWorkflow(repo, ref, inputs) {
    await (await kit(repo)).request("POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches", { ...split(repo), workflow_id: "releaseguard.yml", ref, inputs });
  },
  async downloadArtifactFile(repo, runId, artifactName, fileName) {
    const o = await kit(repo);
    const { data } = await o.request("GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts", { ...split(repo), run_id: runId });
    const art = data.artifacts.find((a) => a.name === artifactName && !a.expired);
    if (!art) return null;
    const zip = await o.request("GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}", { ...split(repo), artifact_id: art.id, archive_format: "zip" });
    return extractFromZip(zip.data as ArrayBuffer, fileName);
  },
};

export async function listRepoPaths(repo: RepoRef): Promise<string[]> {
  const { data } = await (await kit(repo)).request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", { ...split(repo), tree_sha: repo.defaultBranch, recursive: "1" });
  return data.tree.filter((t) => t.type === "blob" && t.path).map((t) => t.path!).slice(0, 5000);
}

export async function openSetupPr(repo: RepoRef, files: Record<string, string>): Promise<string> {
  const o = await kit(repo);
  const r = split(repo);
  const { data: base } = await o.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { ...r, ref: `heads/${repo.defaultBranch}` });
  const branch = `releaseguard-setup-${Date.now()}`;
  await o.request("POST /repos/{owner}/{repo}/git/refs", { ...r, ref: `refs/heads/${branch}`, sha: base.object.sha });
  for (const [path, content] of Object.entries(files)) {
    await o.request("PUT /repos/{owner}/{repo}/contents/{path}", { ...r, path, branch, message: `Add ${path} for ReleaseGuard`, content: Buffer.from(content).toString("base64") });
  }
  const { data: pr } = await o.request("POST /repos/{owner}/{repo}/pulls", {
    ...r, head: branch, base: repo.defaultBranch, title: "Set up ReleaseGuard",
    body: `Adds \`.releaseguard.yml\` and \`${WORKFLOW_FILE}\`.\n\nReview the module paths and mark smoke/critical tests before merging. ReleaseGuard reads the config from \`${repo.defaultBranch}\` once this is merged.`,
  });
  return pr.html_url;
}

export async function listClosedBugIssues(repo: RepoRef) {
  const o = await kit(repo);
  const issues = await o.paginate("GET /repos/{owner}/{repo}/issues", { ...split(repo), state: "closed", labels: "bug", per_page: 100 });
  return issues.filter((i) => !i.pull_request).slice(0, 500).map((i) => ({ number: i.number, title: i.title, body: i.body ?? "", labels: i.labels.map((l) => (typeof l === "string" ? l : l.name ?? "")) }));
}
```

- [ ] **Step 3: Run tests** — `npx vitest run tests/github` → Expected: PASS. Then `npx tsc --noEmit` → Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add lib/github tests/github && git commit -m "Add GitHub App adapter

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Webhook and cron routes

**Files:**
- Create: `app/api/github/webhook/route.ts`, `app/api/cron/timeouts/route.ts`, `lib/github/webhook.ts`
- Test: `tests/github/webhook.test.ts`

**Interfaces:**
- Consumes: `startAnalysis`, `finishAnalysis`, `expireStaleAnalyses` (Task 5); `dbStore`, `recordDelivery`, `repoByFullName`, `upsertInstallationRepos`, `removeInstallation`, `removeRepos` (Task 6); `githubPort` (Task 7).
- Produces: `handleWebhook(input: { event: string; deliveryId: string; signature: string; body: string }, env: WebhookEnv): Promise<{ status: number; body: string }>` where `WebhookEnv` injects `secret`, `recordDelivery`, `onPullRequest`, `onWorkflowRun`, `onInstallation`.

- [ ] **Step 1: Failing test**

`tests/github/webhook.test.ts`:
```ts
import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { handleWebhook } from "@/lib/github/webhook";

const secret = "s3cret";
const sign = (body: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const env = () => {
  const seen = new Set<string>();
  return {
    secret,
    recordDelivery: vi.fn(async (id: string) => (seen.has(id) ? false : (seen.add(id), true))),
    onPullRequest: vi.fn(async () => {}), onWorkflowRun: vi.fn(async () => {}), onInstallation: vi.fn(async () => {}),
  };
};
const pr = JSON.stringify({ action: "opened", number: 7, repository: { full_name: "acme/shop" }, pull_request: { base: { ref: "main" } } });

describe("handleWebhook", () => {
  it("rejects a bad signature", async () => {
    const e = env();
    expect((await handleWebhook({ event: "pull_request", deliveryId: "1", signature: "sha256=bad", body: pr }, e)).status).toBe(401);
    expect(e.onPullRequest).not.toHaveBeenCalled();
  });
  it("routes a signed pull_request event once, and ignores the duplicate delivery", async () => {
    const e = env();
    await handleWebhook({ event: "pull_request", deliveryId: "1", signature: sign(pr), body: pr }, e);
    const again = await handleWebhook({ event: "pull_request", deliveryId: "1", signature: sign(pr), body: pr }, e);
    expect(e.onPullRequest).toHaveBeenCalledTimes(1);
    expect(again.body).toBe("duplicate");
  });
  it("ignores closed pull requests and unrelated workflows", async () => {
    const e = env();
    const closed = JSON.stringify({ action: "closed", number: 7, repository: { full_name: "acme/shop" }, pull_request: {} });
    await handleWebhook({ event: "pull_request", deliveryId: "2", signature: sign(closed), body: closed }, e);
    const run = JSON.stringify({ action: "completed", repository: { full_name: "acme/shop" }, workflow_run: { id: 1, name: "CI", display_title: "CI", path: ".github/workflows/ci.yml", conclusion: "success" } });
    await handleWebhook({ event: "workflow_run", deliveryId: "3", signature: sign(run), body: run }, e);
    expect(e.onPullRequest).not.toHaveBeenCalled();
    expect(e.onWorkflowRun).not.toHaveBeenCalled();
  });
  it("extracts the analysis id from a ReleaseGuard run", async () => {
    const e = env();
    const run = JSON.stringify({ action: "completed", repository: { full_name: "acme/shop" }, workflow_run: { id: 55, name: "ReleaseGuard", display_title: "releaseguard-3f1c2d4e-0000-4000-8000-000000000000", path: ".github/workflows/releaseguard.yml", conclusion: "failure" } });
    await handleWebhook({ event: "workflow_run", deliveryId: "4", signature: sign(run), body: run }, e);
    expect(e.onWorkflowRun).toHaveBeenCalledWith({ fullName: "acme/shop", analysisId: "3f1c2d4e-0000-4000-8000-000000000000", workflowRunId: 55, conclusion: "failure" });
  });
});
```

Run: `npx vitest run tests/github/webhook.test.ts` → Expected: FAIL.

- [ ] **Step 2: Implement**

`lib/github/webhook.ts`:
```ts
import { verify } from "@octokit/webhooks-methods";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

export interface WebhookEnv {
  secret: string;
  recordDelivery(id: string, event: string): Promise<boolean>;
  onPullRequest(e: { fullName: string; prNumber: number; baseRef: string }): Promise<void>;
  onWorkflowRun(e: { fullName: string; analysisId: string; workflowRunId: number; conclusion: string | null }): Promise<void>;
  onInstallation(e: { action: string; payload: Record<string, unknown> }): Promise<void>;
}

const RUN_NAME = /^releaseguard-([0-9a-f-]{36})$/;

export async function handleWebhook(input: { event: string; deliveryId: string; signature: string; body: string }, env: WebhookEnv) {
  if (!input.signature || !(await verify(env.secret, input.body, input.signature))) return { status: 401, body: "bad signature" };
  if (!(await env.recordDelivery(input.deliveryId, input.event))) return { status: 200, body: "duplicate" };
  const p = JSON.parse(input.body);
  if (input.event === "pull_request" && ["opened", "synchronize", "reopened"].includes(p.action)) {
    await env.onPullRequest({ fullName: p.repository.full_name, prNumber: p.number, baseRef: p.pull_request.base.ref });
  } else if (input.event === "workflow_run" && p.action === "completed" && p.workflow_run.path === WORKFLOW_FILE) {
    const m = RUN_NAME.exec(p.workflow_run.display_title ?? p.workflow_run.name ?? "");
    if (m) await env.onWorkflowRun({ fullName: p.repository.full_name, analysisId: m[1], workflowRunId: p.workflow_run.id, conclusion: p.workflow_run.conclusion });
  } else if (input.event === "installation" || input.event === "installation_repositories") {
    await env.onInstallation({ action: p.action, payload: p });
  }
  return { status: 200, body: "ok" };
}
```

`app/api/github/webhook/route.ts`:
```ts
import { after } from "next/server";
import { handleWebhook } from "@/lib/github/webhook";
import { githubPort } from "@/lib/github/client";
import { dbStore, recordDelivery, removeInstallation, removeRepos, repoByFullName, upsertInstallationRepos } from "@/lib/db/queries";
import { startAnalysis } from "@/lib/pipeline/phase-a";
import { finishAnalysis } from "@/lib/pipeline/phase-b";

export const runtime = "nodejs";
export const maxDuration = 60;
const deps = () => ({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() });

export async function POST(req: Request) {
  const body = await req.text();
  const res = await handleWebhook(
    { event: req.headers.get("x-github-event") ?? "", deliveryId: req.headers.get("x-github-delivery") ?? "", signature: req.headers.get("x-hub-signature-256") ?? "", body },
    {
      secret: process.env.GITHUB_WEBHOOK_SECRET!,
      recordDelivery,
      async onPullRequest(e) {
        const repo = await repoByFullName(e.fullName);
        if (!repo || e.baseRef !== repo.defaultBranch) return;
        after(() => startAnalysis(deps(), { repo, prNumber: e.prNumber, trigger: "webhook" }).then(() => undefined)); // reply to GitHub within its 10 s limit
      },
      async onWorkflowRun(e) {
        const repo = await repoByFullName(e.fullName);
        if (repo) after(() => finishAnalysis(deps(), { repo, ...e }).then(() => undefined));
      },
      async onInstallation({ action, payload }) {
        const inst = payload.installation as { id: number; account: { login: string } };
        if (action === "deleted") return void (await removeInstallation(inst.id));
        const added = (payload.repositories ?? payload.repositories_added ?? []) as { id: number; full_name: string }[];
        const removed = (payload.repositories_removed ?? []) as { id: number }[];
        // installation payloads omit default_branch; "main" is corrected on the next sign-in sync
        await upsertInstallationRepos(inst.id, inst.account.login, added.map((r) => ({ id: r.id, full_name: r.full_name, default_branch: "main" })));
        await removeRepos(removed.map((r) => r.id));
      },
    },
  );
  return new Response(res.body, { status: res.status });
}
```

`app/api/cron/timeouts/route.ts`:
```ts
import { githubPort } from "@/lib/github/client";
import { dbStore } from "@/lib/db/queries";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";

export const runtime = "nodejs";
export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new Response("unauthorized", { status: 401 });
  const n = await expireStaleAnalyses({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() });
  return Response.json({ expired: n });
}
```

- [ ] **Step 3: Run tests** — `npx vitest run` → Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add lib/github/webhook.ts app/api/github app/api/cron tests/github/webhook.test.ts && git commit -m "Add verified, de-duplicated webhook and timeout cron

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Sign in with GitHub and sessions

**Files:**
- Create: `lib/auth/session.ts`, `app/api/auth/login/route.ts`, `app/api/auth/callback/route.ts`, `app/api/auth/logout/route.ts`, `middleware.ts`
- Test: `tests/auth/session.test.ts`

**Interfaces:**
- Consumes: `githubApp` (Task 7); `upsertUser`, `linkUserInstallations`, `upsertInstallationRepos` (Task 6).
- Produces: `getSession(): Promise<IronSession<SessionData>>` where `SessionData = { userId?: number; login?: string; avatarUrl?: string; oauthState?: string }`; `requireUser(): Promise<{ userId: number; login: string }>` (redirects to `/app` if signed out); `sameOrigin(req: Request): boolean`.

- [ ] **Step 1: Failing test**

`tests/auth/session.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { sameOrigin } from "@/lib/auth/session";

describe("sameOrigin", () => {
  it("accepts same-origin posts and rejects cross-site ones", () => {
    process.env.APP_URL = "https://rg.example";
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST", headers: { origin: "https://rg.example" } }))).toBe(true);
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST", headers: { origin: "https://evil.example" } }))).toBe(false);
    expect(sameOrigin(new Request("https://rg.example/api/x", { method: "POST" }))).toBe(false);
  });
});
```

- [ ] **Step 2: Implement**

`lib/auth/session.ts`:
```ts
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getIronSession } from "iron-session";

export interface SessionData { userId?: number; login?: string; avatarUrl?: string; oauthState?: string }

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), {
    password: process.env.SESSION_SECRET!,
    cookieName: "rg_session",
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 },
  });
}

export async function requireUser() {
  const s = await getSession();
  if (!s.userId || !s.login) redirect("/app");
  return { userId: s.userId, login: s.login };
}

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  return !!origin && origin === new URL(process.env.APP_URL!).origin;
}
```

`app/api/auth/login/route.ts`:
```ts
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/auth/session";

export async function GET() {
  const s = await getSession();
  s.oauthState = randomBytes(16).toString("hex");
  await s.save();
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", process.env.GITHUB_APP_CLIENT_ID!);
  url.searchParams.set("redirect_uri", `${process.env.APP_URL}/api/auth/callback`);
  url.searchParams.set("state", s.oauthState);
  return Response.redirect(url, 302);
}
```

`app/api/auth/callback/route.ts`:
```ts
import { Octokit } from "@octokit/app";
import { getSession } from "@/lib/auth/session";
import { githubApp } from "@/lib/github/app";
import { linkUserInstallations, upsertInstallationRepos, upsertUser } from "@/lib/db/queries";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const s = await getSession();
  if (!url.searchParams.get("code") || url.searchParams.get("state") !== s.oauthState) return new Response("Sign-in failed: invalid state. Try again from /app.", { status: 400 });
  const { authentication } = await githubApp().oauth.createToken({ code: url.searchParams.get("code")! });
  // The user token is used only here, then discarded.
  const user = new Octokit({ auth: authentication.token });
  const { data: me } = await user.request("GET /user");
  const userId = await upsertUser({ id: me.id, login: me.login, name: me.name, avatar_url: me.avatar_url });
  const { data: inst } = await user.request("GET /user/installations", { per_page: 100 });
  const mine = inst.installations.filter((i) => String(i.app_id) === process.env.GITHUB_APP_ID);
  await linkUserInstallations(userId, mine.map((i) => ({ id: i.id, account: (i.account && "login" in i.account ? i.account.login : i.account?.name) ?? "unknown" })));
  for (const i of mine) {
    const repos = await user.paginate("GET /user/installations/{installation_id}/repositories", { installation_id: i.id, per_page: 100 });
    await upsertInstallationRepos(i.id, (i.account && "login" in i.account ? i.account.login : "unknown"), repos.map((r) => ({ id: r.id, full_name: r.full_name, default_branch: r.default_branch })));
  }
  s.userId = userId; s.login = me.login; s.avatarUrl = me.avatar_url; s.oauthState = undefined;
  await s.save();
  return Response.redirect(new URL("/app/repos", process.env.APP_URL), 302);
}
```

`app/api/auth/logout/route.ts`:
```ts
import { getSession, sameOrigin } from "@/lib/auth/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  (await getSession()).destroy();
  return Response.redirect(new URL("/app", process.env.APP_URL), 303);
}
```

`middleware.ts`:
```ts
import { NextResponse, type NextRequest } from "next/server";

// Cheap gate: pages also call requireUser(), which validates the sealed cookie.
export function middleware(req: NextRequest) {
  if (!req.cookies.has("rg_session")) return NextResponse.redirect(new URL("/app", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/app/repos/:path*", "/app/analyses/:path*"] };
```

- [ ] **Step 3: Run tests** — `npx vitest run tests/auth` → PASS; `npx tsc --noEmit` → no errors.

- [ ] **Step 4: Commit**

```bash
git add lib/auth app/api/auth middleware.ts tests/auth && git commit -m "Add sign in with GitHub and sessions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Dashboard pages, manual analysis, setup PR, defects

**Files:**
- Create: `app/app/page.tsx`, `app/app/repos/page.tsx`, `app/app/repos/[id]/page.tsx`, `app/app/analyses/[id]/page.tsx`, `app/app/ui.tsx`, `app/api/analyses/route.ts`, `app/api/repos/[id]/setup-pr/route.ts`, `app/api/repos/[id]/defects/route.ts`, `lib/defects/import.ts`, `lib/github/pr-url.ts`, `templates/releaseguard-workflow.yml`
- Test: `tests/defects/import.test.ts`, `tests/smoke/pr-url.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `parsePrUrl(url: string): { fullName: string; prNumber: number } | null` (in `lib/github/pr-url.ts`)
  - `defectsFromIssues(issues, modules: string[]): NewDefect[]`, `defectsFromUpload(text: string, kind: "csv" | "json"): { ok: true; rows: NewDefect[] } | { ok: false; errors: string[] }`

- [ ] **Step 1: Failing tests**

`tests/defects/import.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { defectsFromIssues, defectsFromUpload } from "@/lib/defects/import";

describe("defect import", () => {
  it("maps issues to defects, guessing module and severity from labels", () => {
    const [d] = defectsFromIssues([{ number: 311, title: "Refund exceeded charge", body: "after coupon", labels: ["bug", "critical", "refunds"] }], ["refunds", "cart"]);
    expect(d).toMatchObject({ source: "github_issue", externalRef: "#311", module: "refunds", severity: "critical", title: "Refund exceeded charge" });
  });
  it("parses CSV with a header row and rejects bad severities", () => {
    const ok = defectsFromUpload("id,title,description,module,severity,tests\nBUG-1,Neg total,discount not capped,checkout,high,tests/a.test.js;tests/b.test.js", "csv");
    expect(ok).toMatchObject({ ok: true, rows: [{ externalRef: "BUG-1", tests: ["tests/a.test.js", "tests/b.test.js"] }] });
    expect(defectsFromUpload("id,title,description,module,severity,tests\nBUG-2,x,y,cart,urgent,", "csv").ok).toBe(false);
  });
  it("parses JSON arrays", () => {
    expect(defectsFromUpload(JSON.stringify([{ id: "BUG-3", title: "t", description: "d", module: "cart", severity: "low", tests: [] }]), "json").ok).toBe(true);
  });
});
```

`tests/smoke/pr-url.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { parsePrUrl } from "@/lib/github/pr-url";

describe("parsePrUrl", () => {
  it("accepts github.com PR links only", () => {
    expect(parsePrUrl("https://github.com/acme/shop/pull/42")).toEqual({ fullName: "acme/shop", prNumber: 42 });
    expect(parsePrUrl("https://github.com/acme/shop/pull/42/files")).toEqual({ fullName: "acme/shop", prNumber: 42 });
    expect(parsePrUrl("https://evil.com/acme/shop/pull/42")).toBeNull();
    expect(parsePrUrl("not a url")).toBeNull();
  });
});
```

Run: `npx vitest run tests/defects tests/smoke/pr-url.test.ts` → Expected: FAIL.

- [ ] **Step 2: Implement helpers**

`lib/github/pr-url.ts`:
```ts
export function parsePrUrl(input: string): { fullName: string; prNumber: number } | null {
  try {
    const u = new URL(input.trim());
    const m = u.hostname === "github.com" ? u.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/) : null;
    return m ? { fullName: `${m[1]}/${m[2]}`, prNumber: Number(m[3]) } : null;
  } catch { return null; }
}
```

`lib/defects/import.ts`:
```ts
import { z } from "zod";
import type { NewDefect } from "@/lib/db/queries";

const SEVERITIES = ["critical", "high", "medium", "low"] as const;
const Row = z.object({
  id: z.string().min(1).max(64), title: z.string().min(1).max(300), description: z.string().max(5000).default(""),
  module: z.string().min(1).max(64), severity: z.enum(SEVERITIES), tests: z.array(z.string().regex(/^[\w./-]+$/)).default([]),
});

export function defectsFromIssues(issues: { number: number; title: string; body: string; labels: string[] }[], modules: string[]): NewDefect[] {
  return issues.map((i) => {
    const labels = i.labels.map((l) => l.toLowerCase());
    return {
      source: "github_issue", externalRef: `#${i.number}`, title: i.title.slice(0, 300), description: i.body.slice(0, 5000),
      module: modules.find((m) => labels.includes(m.toLowerCase()) || i.title.toLowerCase().includes(m.toLowerCase())) ?? "unassigned",
      severity: SEVERITIES.find((s) => labels.includes(s)) ?? "medium", tests: [],
    };
  });
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim());
  const cells = (l: string) => { const out: string[] = []; let cur = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((c) => c.trim()); };
  const head = cells(lines[0] ?? "");
  return lines.slice(1).map((l) => Object.fromEntries(cells(l).map((c, i) => [head[i], c])));
}

export function defectsFromUpload(text: string, kind: "csv" | "json"): { ok: true; rows: NewDefect[] } | { ok: false; errors: string[] } {
  if (text.length > 2_000_000) return { ok: false, errors: ["File is larger than 2 MB"] };
  let raw: unknown[];
  try {
    raw = kind === "json" ? JSON.parse(text) : parseCsv(text).map((r) => ({ ...r, tests: r.tests ? r.tests.split(";").map((t) => t.trim()).filter(Boolean) : [] }));
  } catch (e) { return { ok: false, errors: [(e as Error).message] }; }
  if (!Array.isArray(raw)) return { ok: false, errors: ["Expected a list of defects"] };
  const rows: NewDefect[] = [], errors: string[] = [];
  raw.forEach((r, i) => {
    const p = Row.safeParse(r);
    if (!p.success) errors.push(`row ${i + 1}: ${p.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join(", ")}`);
    else rows.push({ source: "upload", externalRef: p.data.id, title: p.data.title, description: p.data.description, module: p.data.module, severity: p.data.severity, tests: p.data.tests });
  });
  return errors.length ? { ok: false, errors } : { ok: true, rows };
}
```

- [ ] **Step 3: Workflow template**

`templates/releaseguard-workflow.yml`:
```yaml
# Added by ReleaseGuard. Runs only the tests ReleaseGuard selects for a pull request.
name: ReleaseGuard
run-name: releaseguard-${{ inputs.analysis_id }}
on:
  workflow_dispatch:
    inputs:
      analysis_id: { description: "ReleaseGuard analysis id", required: true }
      head_sha: { description: "Commit to test", required: true }
      tests: { description: "Space-separated test files from .releaseguard.yml", required: true }
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with: { ref: "${{ inputs.head_sha }}" }
      - uses: actions/setup-node@v4
        if: hashFiles('package.json') != ''
        with: { node-version: 22 }
      - if: hashFiles('package-lock.json') != ''
        run: npm ci
      - uses: actions/setup-python@v5
        if: hashFiles('requirements.txt') != ''
        with: { python-version: "3.12" }
      - if: hashFiles('requirements.txt') != ''
        run: pip install -r requirements.txt pytest
      - name: Run selected tests
        env: { RG_TESTS: "${{ inputs.tests }}" }
        shell: bash
        run: |
          set +e
          for t in $RG_TESTS; do [[ "$t" =~ ^[A-Za-z0-9_./-]+$ ]] || { echo "Rejected test path: $t"; exit 2; }; done
          CMD=$(node -e "const y=require('fs').readFileSync('.releaseguard.yml','utf8');const m=y.match(/^test_command:\s*\"?(.+?)\"?\s*$/m);process.stdout.write(m?m[1]:'')")
          [ -n "$CMD" ] || { echo "test_command missing in .releaseguard.yml"; exit 2; }
          eval "${CMD//\{tests\}/$RG_TESTS}"
          exit 0
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: releaseguard-results, path: junit.xml, if-no-files-found: warn, retention-days: 7 }
```

Note: the test command comes from the repo's own committed `.releaseguard.yml` (reviewed like code); the only external input is the test list, validated against `^[A-Za-z0-9_./-]+$`. The `junit.xml` upload path matches the default `junit_path`; teams changing `junit_path` edit this line too (the setup page says so).

- [ ] **Step 4: API routes**

`app/api/analyses/route.ts`:
```ts
import { getSession, sameOrigin } from "@/lib/auth/session";
import { parsePrUrl } from "@/lib/github/pr-url";
import { dbStore, repoByFullName, repoForUser } from "@/lib/db/queries";
import { githubPort } from "@/lib/github/client";
import { startAnalysis } from "@/lib/pipeline/phase-a";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  if (!s.userId) return new Response("sign in first", { status: 401 });
  const form = await req.formData();
  const pr = parsePrUrl(String(form.get("url") ?? ""));
  if (!pr) return new Response("Paste a link like https://github.com/owner/repo/pull/123", { status: 400 });
  const found = await repoByFullName(pr.fullName);
  const repo = found && (await repoForUser(s.userId, found.id));
  if (!repo) return new Response("That repository is not connected to your ReleaseGuard account.", { status: 404 });
  const row = await startAnalysis({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() }, { repo, prNumber: pr.prNumber, trigger: "manual" });
  return Response.redirect(new URL(`/app/analyses/${row.id}`, process.env.APP_URL), 303);
}
```

`app/api/repos/[id]/setup-pr/route.ts`:
```ts
import fs from "node:fs";
import path from "node:path";
import { getSession, sameOrigin } from "@/lib/auth/session";
import { repoForUser } from "@/lib/db/queries";
import { listRepoPaths, openSetupPr, githubPort } from "@/lib/github/client";
import { starterConfig } from "@/lib/config/starter";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

export const runtime = "nodejs";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  const repo = s.userId ? await repoForUser(s.userId, Number((await params).id)) : null;
  if (!repo) return new Response("not found", { status: 404 });
  const files: Record<string, string> = {};
  if (!(await githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch))) files[".releaseguard.yml"] = starterConfig(await listRepoPaths(repo));
  if (!(await githubPort.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch))) files[WORKFLOW_FILE] = fs.readFileSync(path.join(process.cwd(), "templates", "releaseguard-workflow.yml"), "utf8");
  if (!Object.keys(files).length) return Response.redirect(new URL(`/app/repos/${repo.id}`, process.env.APP_URL), 303);
  return Response.redirect(await openSetupPr(repo, files), 303);
}
```

`app/api/repos/[id]/defects/route.ts`:
```ts
import YAML from "yaml";
import { getSession, sameOrigin } from "@/lib/auth/session";
import { insertDefects, repoForUser, verifyDefect } from "@/lib/db/queries";
import { githubPort, listClosedBugIssues } from "@/lib/github/client";
import { defectsFromIssues, defectsFromUpload } from "@/lib/defects/import";

export const runtime = "nodejs";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  const repo = s.userId ? await repoForUser(s.userId, Number((await params).id)) : null;
  if (!repo || !s.login) return new Response("not found", { status: 404 });
  const form = await req.formData();
  const action = String(form.get("action"));
  if (action === "import-issues") {
    const cfg = await githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch);
    const modules = cfg ? Object.keys((YAML.parse(cfg)?.modules ?? {}) as object) : [];
    await insertDefects(repo.id, defectsFromIssues(await listClosedBugIssues(repo), modules));
  } else if (action === "upload") {
    const file = form.get("file");
    if (!(file instanceof File)) return new Response("Choose a CSV or JSON file", { status: 400 });
    const r = defectsFromUpload(await file.text(), file.name.toLowerCase().endsWith(".json") ? "json" : "csv");
    if (!r.ok) return new Response(`Upload rejected:\n${r.errors.join("\n")}`, { status: 400 });
    await insertDefects(repo.id, r.rows);
  } else if (action === "verify") {
    await verifyDefect(repo.id, Number(form.get("defectId")), s.login);
  } else return new Response("unknown action", { status: 400 });
  return Response.redirect(new URL(`/app/repos/${repo.id}#defects`, process.env.APP_URL), 303);
}
```

- [ ] **Step 5: Pages**

`app/app/ui.tsx`:
```tsx
import Link from "next/link";
import type { Decision } from "@/lib/engine/types";

const TONE: Record<string, string> = { GO: "border-go/60 bg-go/15 text-green-300", REVIEW: "border-warn/60 bg-warn/15 text-amber-300", NO_GO: "border-danger/60 bg-danger/15 text-red-300", INCOMPLETE: "border-line bg-panel text-slate-300" };
export const DecisionPill = ({ d }: { d: Decision | null }) => <span className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${TONE[d ?? "INCOMPLETE"]}`}>{d ?? "running"}</span>;

export function Shell({ login, children }: { login?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <header className="flex items-center gap-4 py-5">
        <Link href="/app/repos" className="text-lg font-bold">Release<span className="text-accent">Guard</span> AI</Link>
        <Link href="/" className="text-sm text-slate-400 hover:text-white">Presentation</Link>
        <Link href="/demo" className="text-sm text-slate-400 hover:text-white">Offline demo</Link>
        {login && (
          <form action="/api/auth/logout" method="post" className="ml-auto flex items-center gap-3 text-sm text-slate-400">
            <span>@{login}</span><button className="rounded-md border border-line px-3 py-1 hover:text-white">Sign out</button>
          </form>
        )}
      </header>
      {children}
    </div>
  );
}
export const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <section className={`rounded-2xl border border-line/60 bg-panel p-5 ${className}`}>{children}</section>;
```

`app/app/page.tsx`:
```tsx
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { Shell, Card } from "./ui";

export default async function Landing() {
  if ((await getSession()).userId) redirect("/app/repos");
  return (
    <Shell>
      <Card className="mt-10 max-w-2xl">
        <h1 className="text-4xl font-extrabold tracking-tight">Know what breaks before you release.</h1>
        <p className="mt-4 text-slate-300">Sign in with GitHub, connect a repository, and every pull request gets a ReleaseGuard check: the real diff, your verified defect history and real test results from your own GitHub Actions, turned into GO, REVIEW, NO_GO or INCOMPLETE.</p>
        <a href="/api/auth/login" className="mt-6 inline-block rounded-lg bg-accent px-5 py-3 font-semibold text-white">Sign in with GitHub</a>
        <p className="mt-3 text-xs text-slate-500">ReleaseGuard stores your GitHub id, login, name and avatar. It never stores your password or keeps your GitHub token.</p>
      </Card>
    </Shell>
  );
}
```

`app/app/repos/page.tsx`:
```tsx
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { reposForUser } from "@/lib/db/queries";
import { Shell, Card } from "../ui";

export default async function Repos() {
  const { userId, login } = await requireUser();
  const repos = await reposForUser(userId);
  return (
    <Shell login={login}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold">Your repositories</h1>
        <a href={`https://github.com/apps/${process.env.GITHUB_APP_SLUG}/installations/new`} className="rounded-lg bg-accent px-4 py-2 font-semibold">Connect repositories</a>
      </div>
      <Card className="mt-6">
        <form action="/api/analyses" method="post" className="flex flex-wrap gap-3">
          <label htmlFor="url" className="sr-only">Pull request link</label>
          <input id="url" name="url" required placeholder="https://github.com/owner/repo/pull/123" className="min-w-0 flex-1 rounded-lg border border-line bg-ink px-3 py-2" />
          <button className="rounded-lg border border-accent px-4 py-2 font-semibold">Analyse pull request</button>
        </form>
      </Card>
      <div className="mt-6 grid gap-3">
        {repos.length === 0 && <Card><p className="text-slate-300">No repositories yet. Click <b>Connect repositories</b>, pick repos on GitHub, then sign in again to refresh this list.</p></Card>}
        {repos.map((r) => (
          <Link key={r.id} href={`/app/repos/${r.id}`}><Card className="hover:border-accent"><p className="font-mono">{r.fullName}</p><p className="text-sm text-slate-400">default branch {r.defaultBranch}</p></Card></Link>
        ))}
      </div>
    </Shell>
  );
}
```

`app/app/repos/[id]/page.tsx`:
```tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { analysesForRepo, defectsForRepo, repoForUser } from "@/lib/db/queries";
import { githubPort } from "@/lib/github/client";
import { parseConfig } from "@/lib/config/schema";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";
import { Shell, Card, DecisionPill } from "../../ui";

export default async function RepoPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId, login } = await requireUser();
  const repo = await repoForUser(userId, Number((await params).id));
  if (!repo) notFound();
  const [cfgText, wf, list, defects] = await Promise.all([
    githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch), githubPort.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch),
    analysesForRepo(repo.id), defectsForRepo(repo.id),
  ]);
  const cfg = cfgText ? parseConfig(cfgText) : null;
  const ready = cfg?.ok && wf;
  return (
    <Shell login={login}>
      <h1 className="font-mono text-2xl">{repo.fullName}</h1>
      <Card className="mt-6">
        <h2 className="text-xl font-semibold">Setup</h2>
        <ul className="mt-3 space-y-1 text-sm">
          <li>.releaseguard.yml: {!cfgText ? "missing" : cfg?.ok ? "valid" : <span className="text-red-300">invalid: {cfg && !cfg.ok && cfg.errors.join("; ")}</span>}</li>
          <li>{WORKFLOW_FILE}: {wf ? "present" : "missing"}</li>
        </ul>
        {!ready && (
          <form action={`/api/repos/${repo.id}/setup-pr`} method="post" className="mt-4">
            <button className="rounded-lg bg-accent px-4 py-2 font-semibold">Open setup PR</button>
            <p className="mt-2 text-xs text-slate-400">Adds the missing files on a new branch. Review module paths and mark smoke/critical tests before merging. If you change junit_path, change the upload path in the workflow too.</p>
          </form>
        )}
      </Card>
      <Card className="mt-6">
        <h2 className="text-xl font-semibold">Analyses</h2>
        <table className="mt-3 w-full text-sm"><tbody>
          {list.map((a) => (
            <tr key={a.id} className="border-t border-line/50"><td className="py-2"><Link className="hover:text-accent" href={`/app/analyses/${a.id}`}>#{a.prNumber} {a.title}</Link></td><td className="font-mono text-slate-400">{a.headSha.slice(0, 7)}</td><td>{a.state}</td><td><DecisionPill d={a.decision} /></td></tr>
          ))}
          {!list.length && <tr><td className="py-2 text-slate-400">No analyses yet. Open or update a pull request, or paste its link on the repositories page.</td></tr>}
        </tbody></table>
      </Card>
      <Card className="mt-6" >
        <h2 id="defects" className="text-xl font-semibold">Defect library</h2>
        <div className="mt-3 flex flex-wrap gap-3">
          <form action={`/api/repos/${repo.id}/defects`} method="post"><input type="hidden" name="action" value="import-issues" /><button className="rounded-lg border border-line px-3 py-2">Import closed issues labelled bug</button></form>
          <form action={`/api/repos/${repo.id}/defects`} method="post" encType="multipart/form-data" className="flex gap-2"><input type="hidden" name="action" value="upload" /><label htmlFor="file" className="sr-only">Defect file</label><input id="file" name="file" type="file" accept=".csv,.json" required className="text-sm" /><button className="rounded-lg border border-line px-3 py-2">Upload CSV/JSON</button></form>
        </div>
        <p className="mt-2 text-xs text-slate-400">CSV columns: id,title,description,module,severity,tests (tests separated by ;). Only verified defects are used by BugDNA.</p>
        <table className="mt-3 w-full text-sm"><tbody>
          {defects.map((d) => (
            <tr key={d.id} className="border-t border-line/50"><td className="py-2 font-mono text-slate-400">{d.externalRef}</td><td>{d.title}</td><td>{d.module}</td><td>{d.severity}</td>
              <td>{d.verified ? <span className="text-green-300">verified by @{d.verifiedBy}</span> : <form action={`/api/repos/${repo.id}/defects`} method="post"><input type="hidden" name="action" value="verify" /><input type="hidden" name="defectId" value={d.id} /><button className="rounded border border-line px-2 py-0.5">Verify</button></form>}</td></tr>
          ))}
        </tbody></table>
      </Card>
    </Shell>
  );
}
```

`app/app/analyses/[id]/page.tsx`:
```tsx
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { analysisForUser, repoForUser } from "@/lib/db/queries";
import { toMarkdown } from "@/lib/engine/report";
import type { ChangeResult, ImpactResult, Match, SelectedTest, Verdict } from "@/lib/engine/types";
import { Shell, Card, DecisionPill } from "../../ui";

export const dynamic = "force-dynamic";

export default async function AnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId, login } = await requireUser();
  const a = await analysisForUser(userId, (await params).id);
  if (!a) notFound();
  const repo = await repoForUser(userId, a.repoId);
  const s = a.stages as { change?: Omit<ChangeResult, "parsed" | "tokens">; impact?: ImpactResult; bugdna?: { matches: Match[] }; selection?: SelectedTest[]; verdict?: Verdict };
  const report = s.verdict && s.change && s.impact ? toMarkdown({ title: `${repo?.fullName} #${a.prNumber} ${a.title}`, generatedAt: (a.decidedAt ?? a.createdAt).toISOString(), commit: a.headSha, change: s.change, impact: s.impact, matches: s.bugdna?.matches ?? [], verdict: s.verdict }) : null;
  return (
    <Shell login={login}>
      {(a.state === "analysing" || a.state === "testing") && <meta httpEquiv="refresh" content="5" />}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{repo?.fullName} #{a.prNumber}: {a.title}</h1><DecisionPill d={a.decision} />
      </div>
      <p className="mt-1 font-mono text-sm text-slate-400">commit {a.headSha.slice(0, 7)} · {a.state}{a.risk !== null ? ` · risk ${a.risk}/100` : ""}</p>
      {a.error && <Card className="mt-4 border-danger/50"><p className="text-red-300">{a.error}</p></Card>}
      {s.verdict && <Card className="mt-4"><h2 className="font-semibold">Why</h2><ul className="mt-2 space-y-1 text-sm">{s.verdict.reasons.map((r, i) => <li key={i}><b>{r.kind}:</b> {r.text}</li>)}</ul></Card>}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {s.change && <Card><h2 className="font-semibold">ChangeIQ</h2><p className="mt-1 text-sm text-slate-400">{s.change.files.length} files · functions: {s.change.functions.join(", ") || "module scope"}</p><ul className="mt-2 space-y-1 text-sm">{s.change.signals.map((x, i) => <li key={i}>[{x.severity}] {x.title}</li>)}</ul></Card>}
        {s.impact && <Card><h2 className="font-semibold">ImpactGraph</h2><ul className="mt-2 text-sm">{s.impact.modules.map((m) => <li key={m.module}>{m.module} <span className="text-slate-400">depth {m.depth}</span></li>)}</ul>{s.impact.unmapped.length > 0 && <p className="mt-2 text-xs text-amber-300">Not mapped to a module: {s.impact.unmapped.join(", ")}</p>}</Card>}
        {s.bugdna && <Card><h2 className="font-semibold">BugDNA</h2><ul className="mt-2 text-sm">{s.bugdna.matches.map((m) => <li key={m.id} className={m.used ? "" : "opacity-50"}>{m.id} {m.title} <span className="font-mono">{m.score.toFixed(2)}</span></li>)}</ul></Card>}
        {s.selection && <Card><h2 className="font-semibold">TestPilot</h2><ul className="mt-2 text-sm">{s.selection.filter((t) => t.selected).map((t) => <li key={t.id} className="font-mono">{t.file} <span className="font-sans text-slate-400">{t.reasons.join(" · ")}</span></li>)}</ul></Card>}
      </div>
      {s.verdict && <Card className="mt-4"><h2 className="font-semibold">Test evidence</h2><table className="mt-2 w-full text-sm"><tbody>{s.verdict.outcomes.map((o) => <tr key={o.id} className="border-t border-line/50"><td className="py-1 font-mono">{o.id}</td><td>{o.critical ? "critical" : ""}</td><td>{o.status}</td><td className="text-red-300">{o.cases.find((c) => c.error)?.error}</td></tr>)}</tbody></table></Card>}
      {report && <a className="mt-4 inline-block rounded-lg border border-line px-4 py-2" download={`releaseguard-${a.id}.md`} href={`data:text/markdown;charset=utf-8,${encodeURIComponent(report)}`}>Download report (.md)</a>}
    </Shell>
  );
}
```

- [ ] **Step 6: Run tests and build** — `npx vitest run && npx tsc --noEmit && npm run build` → Expected: all PASS, build succeeds.

- [ ] **Step 7: Commit**

```bash
git add app lib/github/pr-url.ts lib/defects templates tests && git commit -m "Add dashboard, manual analysis, setup PR and defect library

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: GitHub App setup guide and the primeshop-demo repository contents

**Files:**
- Create: `docs/github-app-setup.md`, `scripts/make-demo-repo.mjs`
- Test: `tests/smoke/demo-repo.test.ts`

**Interfaces:**
- Consumes: `templates/releaseguard-workflow.yml`, `demo/primeshop/baseline`, `demo/tests/primeshop`, `demo/data/defects.json`, `demo/scenarios/*.diff`, `parseConfig`.
- Produces: `node scripts/make-demo-repo.mjs <outDir>` writes a ready-to-push repo: `main` contents in `<outDir>`, plus `<outDir>/../primeshop-pr-142.diff` and `primeshop-pr-143.diff` with paths prefixed for the repo layout, and `defects.csv` for upload.

- [ ] **Step 1: Failing test**

`tests/smoke/demo-repo.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseConfig } from "@/lib/config/schema";
import { defectsFromUpload } from "@/lib/defects/import";

describe("make-demo-repo", () => {
  it("produces a repo with a valid config, the workflow, tests and defects", () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "psd-"));
    const repo = path.join(out, "primeshop-demo");
    execFileSync(process.execPath, ["scripts/make-demo-repo.mjs", repo]);
    const cfg = parseConfig(fs.readFileSync(path.join(repo, ".releaseguard.yml"), "utf8"));
    if (!cfg.ok) throw new Error(cfg.errors.join("; "));
    expect(cfg.config.tests).toHaveLength(13);
    for (const t of cfg.config.tests) expect(fs.existsSync(path.join(repo, t.file)), t.file).toBe(true);
    expect(fs.existsSync(path.join(repo, ".github/workflows/releaseguard.yml"))).toBe(true);
    expect(defectsFromUpload(fs.readFileSync(path.join(out, "defects.csv"), "utf8"), "csv")).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(out, "primeshop-pr-142.diff"), "utf8")).toContain("+++ b/src/checkout/pricing.js");
  });
});
```

- [ ] **Step 2: Implement the script**

`scripts/make-demo-repo.mjs`:
```js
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
fs.writeFileSync(path.join(out, "package.json"), JSON.stringify({ name: "primeshop-demo", private: true, scripts: { test: "node --test tests/" } }, null, 2) + "\n");
fs.writeFileSync(path.join(out, "README.md"), "# PrimeShop demo\n\nSynthetic shop used to demonstrate ReleaseGuard AI. Fake payments only.\n");

for (const n of [142, 143]) {
  const diff = fs.readFileSync(path.join(demo, `scenarios/pr-${n}.diff`), "utf8").replaceAll("a/checkout/", "a/src/checkout/").replaceAll("b/checkout/", "b/src/checkout/");
  fs.writeFileSync(path.join(out, "..", `primeshop-pr-${n}.diff`), diff);
}
const defects = JSON.parse(fs.readFileSync(path.join(demo, "data/defects.json"), "utf8")).filter((d) => d.verified);
const csv = (s) => `"${String(s).replaceAll('"', "'")}"`;
fs.writeFileSync(path.join(out, "..", "defects.csv"), ["id,title,description,module,severity,tests", ...defects.map((d) => [d.id, csv(d.title), csv(d.description), d.module, d.severity, d.tests.map((t) => `tests/${t}.test.js`).join(";")].join(","))].join("\n") + "\n");
console.log("primeshop-demo written to", out);
```

Note: `demo/data/tests.json` stores file names without the `tests/` prefix and defects store test ids; the script prefixes both so they match the repo layout.

- [ ] **Step 3: Setup guide**

`docs/github-app-setup.md`:
````markdown
# Setting up ReleaseGuard (one-time)

## 1. Create the GitHub App
1. Go to https://github.com/settings/apps/new (or your organisation's Settings → Developer settings → GitHub Apps → New).
2. Fill in:
   - **GitHub App name:** `ReleaseGuard AI` (must be unique; note the slug in the URL afterwards)
   - **Homepage URL:** `https://release-guard-ai.vercel.app/app`
   - **Callback URL:** `https://release-guard-ai.vercel.app/api/auth/callback`
   - Tick **Request user authorization (OAuth) during installation**
   - **Webhook URL:** `https://release-guard-ai.vercel.app/api/github/webhook`
   - **Webhook secret:** a long random string (save it)
3. **Repository permissions:** Actions: Read and write · Checks: Read and write · Contents: Read and write · Issues: Read-only · Metadata: Read-only · Pull requests: Read and write
4. **Subscribe to events:** Pull request · Workflow run (Installation events are sent automatically)
5. **Where can this app be installed:** Only on this account (for the demo)
6. Create, then on the app page: **Generate a new client secret** (save it) and **Generate a private key** (downloads a `.pem`).

## 2. Add the database
Vercel → project → Storage → Create → Neon Postgres → connect to the project. `DATABASE_URL` is added automatically.
Then locally: `vercel env pull .env.local` and `npm run db:migrate`.

## 3. Environment variables (Vercel → Settings → Environment Variables)
| Name | Value |
|---|---|
| GITHUB_APP_ID | App ID from the app page |
| GITHUB_APP_SLUG | the app's URL slug, e.g. `releaseguard-ai` |
| GITHUB_APP_CLIENT_ID | Client ID |
| GITHUB_APP_CLIENT_SECRET | the client secret |
| GITHUB_APP_PRIVATE_KEY | contents of the `.pem` file |
| GITHUB_WEBHOOK_SECRET | the webhook secret |
| SESSION_SECRET | 32+ random characters |
| CRON_SECRET | random string |
| APP_URL | `https://release-guard-ai.vercel.app` |

Redeploy after saving.

## 4. Demo repository
```powershell
node scripts/make-demo-repo.mjs ..\primeshop-demo
```
Push it as `primeshop-demo` on your account, install the ReleaseGuard app on it, sign in at `/app`, upload `defects.csv` and verify the defects. Then create two branches from `main`, apply `primeshop-pr-142.diff` and `primeshop-pr-143.diff` (`git apply`), push, and open a pull request for each.
````

- [ ] **Step 4: Run test** — `npx vitest run tests/smoke/demo-repo.test.ts` → Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add docs/github-app-setup.md scripts tests/smoke/demo-repo.test.ts && git commit -m "Add GitHub App setup guide and primeshop-demo builder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Deploy and end-to-end verification

**Files:**
- Modify: `README.md` (product section, setup link, known limitations)

**Interfaces:**
- Consumes: everything. Requires the user's manual steps from `docs/github-app-setup.md`.

- [ ] **Step 1: Full local verification**

Run: `npm test && npm run test:demo-engine && npm run test:primeshop && npx tsc --noEmit && npm run build`
Expected: every suite passes; build succeeds.

- [ ] **Step 2: README**

Add under the top table in `README.md`:
```markdown
| `/app` | The real product: sign in with GitHub, connect repos, ReleaseGuard checks on every pull request |

## Real product setup

One-time setup (GitHub App, Neon database, environment variables) is in [docs/github-app-setup.md](docs/github-app-setup.md). Design: [docs/superpowers/specs/2026-12-01-releaseguard-real-app-design.md](docs/superpowers/specs/2026-12-01-releaseguard-real-app-design.md).

Known limitations of v1: no LLM layer, defect search is TF-IDF (no embeddings), performance risk is not measured, GitHub only, function detection is line-based.
```

- [ ] **Step 3: Commit and push (user approval required before pushing)**

```bash
git add README.md && git commit -m "Document the real product

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push origin main
```

- [ ] **Step 4: User completes `docs/github-app-setup.md` steps 1–3; run `npm run db:migrate` against Neon.**

- [ ] **Step 5: End-to-end on primeshop-demo (user approves repo creation first)**

Expected:
1. `/` still shows the presentation, `/demo` still returns NO_GO risk 67 for PR #142.
2. Sign in at `/app`; `primeshop-demo` is listed; setup shows both files present.
3. Upload `defects.csv`, verify all 8 defects.
4. Open the PR from `primeshop-pr-142.diff`: a **ReleaseGuard** check appears in progress, the workflow runs 10 tests, the check completes as **failure / NO_GO** with `tests/refunds-never-exceed-charge.test.js` failing.
5. Open the PR from `primeshop-pr-143.diff`: check completes as **success / GO**.
6. Push a new commit to PR #142: the old analysis shows `superseded`, a new one runs.
7. Analysis page shows all stages and the report downloads.
````

---

## Self-review notes (resolved)

- Spec §3 step 3 (setup PR) → Task 10 setup-pr route + Task 7 `openSetupPr`; §4 Phase A/B → Task 5; timeout cron → Tasks 5, 8; §6 schema → Task 3; §7 workflow → Task 10 template; §8 data model → Task 6; §9 security → Tasks 8 (signatures, dedupe), 9 (sessions, origin), 6 (scoping), 3 (path regex), 10 (upload validation, 2 MB); §10 failures → Task 5 tests; §11 demo repo → Task 11; §12 testing → Tasks 2–11 + Task 12 E2E.
- Interface names checked across tasks: `startAnalysis`, `finishAnalysis`, `expireStaleAnalyses`, `markIncomplete`, `diffFromFiles`, `checkRunOutput`, `githubPort`, `dbStore`, `repoForUser`, `repoByFullName`, `parseConfig`, `starterConfig`, `parseJUnit`, `parsePrUrl`, `defectsFromIssues`, `defectsFromUpload`.
