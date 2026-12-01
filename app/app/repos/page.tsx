import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { reposForUser } from "@/lib/db/queries";
import { Shell, Card } from "../ui";

export const dynamic = "force-dynamic";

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
