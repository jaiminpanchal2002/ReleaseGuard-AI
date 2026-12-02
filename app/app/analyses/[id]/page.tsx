import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { analysisForUser, repoForUser } from "@/lib/db/queries";
import { toMarkdown } from "@/lib/engine/report";
import type { ChangeResult, ImpactResult, Match, SelectedTest, Verdict } from "@/lib/engine/types";
import { Shell, Card, DecisionPill } from "../../ui";

export const dynamic = "force-dynamic";

export default async function AnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId, login } = await requireUser();
  const aid = (await params).id;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(aid)) notFound();
  const a = await analysisForUser(userId, aid);
  if (!a) notFound();
  const repo = await repoForUser(userId, a.repoId);
  const s = a.stages as { change?: Omit<ChangeResult, "parsed" | "tokens">; impact?: ImpactResult; bugdna?: { matches: Match[] }; selection?: SelectedTest[]; verdict?: Verdict };
  const report = s.verdict && s.change && s.impact ? toMarkdown({ title: `${repo?.fullName} #${a.prNumber} ${a.title}`, generatedAt: (a.decidedAt ?? a.createdAt).toISOString(), commit: a.headSha, change: s.change, impact: s.impact, matches: s.bugdna?.matches ?? [], verdict: s.verdict }) : null;
  // The JSON report exists for every analysis, including INCOMPLETE ones (it then carries the error).
  const json = JSON.stringify({ repo: repo?.fullName, pr: a.prNumber, title: a.title, commit: a.headSha, state: a.state, decision: a.decision, risk: a.risk, error: a.error, createdAt: a.createdAt, decidedAt: a.decidedAt, change: s.change ?? null, impact: s.impact ?? null, bugdna: s.bugdna ?? null, selection: s.selection ?? null, verdict: s.verdict ?? null }, null, 2);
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
      <div className="mt-4 flex flex-wrap gap-3">
        {report && <a className="rounded-lg border border-line px-4 py-2" download={`releaseguard-${a.id}.md`} href={`data:text/markdown;charset=utf-8,${encodeURIComponent(report)}`}>Download report (.md)</a>}
        {a.state !== "analysing" && a.state !== "testing" && <a className="rounded-lg border border-line px-4 py-2" download={`releaseguard-${a.id}.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(json)}`}>Download report (.json)</a>}
      </div>
    </Shell>
  );
}
