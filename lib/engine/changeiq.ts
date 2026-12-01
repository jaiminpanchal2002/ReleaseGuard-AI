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
