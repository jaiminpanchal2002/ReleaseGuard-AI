// Test Execution: build the candidate from baseline + diff, then run only registered test files.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");

function buildCandidate(baselineDir, parsedDiff, outDir) {
  fs.cpSync(baselineDir, outDir, { recursive: true });
  for (const f of parsedDiff) {
    const target = path.join(outDir, f.path);
    if (!target.startsWith(outDir + path.sep)) throw new Error(`Unsafe path ${f.path}`);
    const lines = fs.existsSync(target) ? fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n").split("\n") : [];
    let cursor = 0;
    for (const h of f.hunks) {
      const oldL = h.lines.filter((l) => l.op !== "+").map((l) => l.text);
      const newL = h.lines.filter((l) => l.op !== "-").map((l) => l.text);
      let at = -1;
      for (let i = cursor; i <= lines.length - oldL.length && at < 0; i++) {
        if (oldL.every((t, j) => lines[i + j] === t)) at = i;
      }
      if (at < 0) throw new Error(`Patch does not apply to ${f.path}`);
      lines.splice(at, oldL.length, ...newL);
      cursor = at + newL.length;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, lines.join("\n"));
  }
}

// Fixed command and arguments only: no shell, and no text from the diff or an AI reaches the command line.
function runTests({ appDir, testsDir, tests, timeoutMs, perTestTimeoutMs }, onResult = () => {}) {
  const byFile = new Map(tests.map((t) => [t.file, t.id]));
  const args = [
    "--test",
    `--test-reporter=${pathToFileURL([path.join(__dirname, "reporter.mjs"), path.join(process.cwd(), "demo", "engine", "reporter.mjs")].find((p) => fs.existsSync(p))).href}`,
    `--test-timeout=${perTestTimeoutMs}`,
    ...tests.map((t) => path.join(testsDir, t.file)),
  ];
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PRIMESHOP_DIR: appDir };

  return new Promise((resolve) => {
    const results = [];
    let stdout = "";
    let stderr = "";
    let buf = "";
    let infraError = null;
    const started = Date.now();
    const child = spawn(process.execPath, args, { cwd: testsDir, env, timeout: timeoutMs, windowsHide: true });

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const r = JSON.parse(line);
          r.testId = byFile.get(path.basename(r.file || "")) || null;
          results.push(r);
          onResult(r);
        } catch { /* non-JSON output stays in the raw log */ }
      }
    });
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", (e) => (infraError = e.message));
    child.on("close", (exitCode, signal) => {
      const timedOut = signal !== null;
      if (timedOut && !infraError) infraError = `Test run exceeded ${timeoutMs} ms and was stopped`;
      resolve({ results, stdout, stderr, exitCode, timedOut, infraError, durationMs: Date.now() - started });
    });
  });
}

module.exports = { buildCandidate, runTests };
