// ChangeIQ: parse a unified diff and find changed functions and risky edits.
const fs = require("node:fs");
const path = require("node:path");

const MONEY = /\b(total|subtotal|discount|refund\w*|amount|price|charge\w*)\b/i;
const JS_WORDS = new Set(["const", "let", "var", "return", "function", "require", "module", "exports", "true", "false", "null", "new", "this"]);

// Repository content is untrusted: only accept relative paths inside the project.
function safeRelPath(p) {
  const clean = path.posix.normalize(p);
  if (!clean || clean.startsWith("..") || path.isAbsolute(clean) || clean.includes("\0")) throw new Error(`Unsafe path in diff: ${p}`);
  return clean;
}

function parseDiff(text) {
  const files = [];
  let file = null;
  let hunk = null;
  for (const line of String(text).replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("diff --git")) { file = hunk = null; continue; }
    if (!hunk && line.startsWith("--- ")) continue;
    if (!hunk && line.startsWith("+++ ")) {
      file = { path: safeRelPath(line.slice(4).trim().replace(/^b\//, "")), hunks: [] };
      files.push(file);
      continue;
    }
    const m = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (m && file) { hunk = { oldStart: +m[1], newStart: +m[2], lines: [] }; file.hunks.push(hunk); continue; }
    if (hunk && /^[ +-]/.test(line)) hunk.lines.push({ op: line[0], text: line.slice(1) });
  }
  if (!files.length || files.some((f) => !f.hunks.length)) throw new Error("Not a valid unified diff");
  return files;
}

// shortcut: nearest preceding declaration, not a real AST; fine for flat demo modules, swap for a parser on real repos.
function enclosingFunction(srcLines, lineNo) {
  for (let i = Math.min(lineNo, srcLines.length) - 1; i >= 0; i--) {
    if (i < lineNo - 1 && /^}/.test(srcLines[i])) return null;
    const m = srcLines[i].match(/function\s+(\w+)|(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/);
    if (m) return m[1] || m[2];
  }
  return null;
}

function objectFields(lines) {
  const out = new Map();
  for (const l of lines) for (const [, k, v] of l.matchAll(/(\w+):\s*([\w.]+)/g)) out.set(k, v);
  return out;
}

const words = (text) =>
  text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !JS_WORDS.has(w));

function analyzeChange(diffText, baselineDir) {
  const parsed = parseDiff(diffText);
  const files = [];
  const functions = new Set();
  const signals = [];
  const tokens = [];

  for (const f of parsed) {
    const srcPath = path.join(baselineDir, f.path);
    const src = fs.existsSync(srcPath) ? fs.readFileSync(srcPath, "utf8").replace(/\r\n/g, "\n").split("\n") : [];
    let added = 0;
    let removed = 0;
    const rem = [];
    const add = [];

    for (const h of f.hunks) {
      let oldLine = h.oldStart;
      for (const l of h.lines) {
        if (l.op !== " ") {
          const fn = enclosingFunction(src, oldLine);
          if (fn) functions.add(fn);
          if (!l.text.trim().startsWith("//")) tokens.push(...words(l.text)); // comments describe intent, not behaviour
          if (l.op === "+") { add.push(l.text); added++; } else { rem.push(l.text); removed++; }
        }
        if (l.op !== "+") oldLine++;
      }
    }
    files.push({ path: f.path, added, removed });

    const code = (ls) => ls.filter((l) => !l.trim().startsWith("//"));
    const r = code(rem);
    const a = code(add);
    const count = (ls, re) => ls.filter((l) => re.test(l)).length;

    if (count(r, /Math\.(min|max)\(/) > count(a, /Math\.(min|max)\(/)) {
      signals.push({ severity: "high", file: f.path, title: "Boundary check removed",
        detail: "A Math.min/Math.max clamp was deleted, so a value is no longer capped.", keywords: ["cap", "capped", "negative", "exceed"] });
    }
    const before = objectFields(r);
    for (const [k, v] of objectFields(a)) {
      if (before.has(k) && before.get(k) !== v) {
        signals.push({ severity: MONEY.test(k) ? "high" : "medium", file: f.path, title: `Output field "${k}" changed`,
          detail: `${k} now comes from "${v}" instead of "${before.get(k)}".`, keywords: [k, v, before.get(k)] });
      }
    }
    if (a.some((l) => /\*\s*quantity|quantity\([^)]*\)\s*\*/.test(l))) {
      signals.push({ severity: "medium", file: f.path, title: "New arithmetic on quantity",
        detail: "A value is multiplied by the cart quantity with no upper bound.", keywords: ["quantity", "coupon"] });
    }
    if ([...r, ...a].some((l) => MONEY.test(l))) {
      signals.push({ severity: "medium", file: f.path, title: "Monetary calculation changed",
        detail: "Lines that compute totals, discounts or refunds were edited.", keywords: ["amount", "total"] });
    }
  }

  // High-severity signals describe the riskiest part of the change, so they weigh double in the defect search.
  for (const s of signals) tokens.push(...s.keywords, ...(s.severity === "high" ? s.keywords : []));
  return { parsed, files, functions: [...functions], signals, tokens };
}

module.exports = { parseDiff, analyzeChange };
