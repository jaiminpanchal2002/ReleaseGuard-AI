import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { analysesForRepo, defectsForRepo, repoForUser } from "@/lib/db/queries";
import { githubPort } from "@/lib/github/client";
import { parseConfig } from "@/lib/config/schema";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";
import { Shell, Card, DecisionPill } from "../../ui";

export const dynamic = "force-dynamic";

export default async function RepoPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId, login } = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const repo = await repoForUser(userId, id);
  if (!repo) notFound();
  // GitHub errors (revoked install, rate limit, outage) must not take down the page.
  const setup = Promise.all([githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch), githubPort.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch)])
    .then(([cfgText, wf]) => ({ ok: true as const, cfgText, wf }))
    .catch((e: unknown) => { console.error("ReleaseGuard setup status read failed", e); return { ok: false as const, cfgText: null, wf: null }; });
  const [status, list, defects] = await Promise.all([setup, analysesForRepo(repo.id), defectsForRepo(repo.id)]);
  const { cfgText, wf } = status;
  const cfg = cfgText ? parseConfig(cfgText) : null;
  const ready = cfg?.ok && wf;
  return (
    <Shell login={login}>
      <h1 className="font-mono text-2xl">{repo.fullName}</h1>
      <Card className="mt-6">
        <h2 className="text-xl font-semibold">Setup</h2>
        {!status.ok ? (
          <p className="mt-3 text-sm text-red-300">Could not read setup status from GitHub.</p>
        ) : (
          <ul className="mt-3 space-y-1 text-sm">
            <li>.releaseguard.yml: {!cfgText ? "missing" : cfg?.ok ? "valid" : <span className="text-red-300">invalid: {cfg && !cfg.ok && cfg.errors.join("; ")}</span>}</li>
            <li>{WORKFLOW_FILE}: {wf ? "present" : "missing"}</li>
          </ul>
        )}
        {status.ok && !ready && (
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
