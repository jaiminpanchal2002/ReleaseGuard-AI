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
