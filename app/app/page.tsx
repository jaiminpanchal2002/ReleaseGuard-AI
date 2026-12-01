import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { Shell, Card } from "./ui";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = { cancelled: "Sign-in was cancelled.", signin: "Sign-in failed. Please try again." };

export default async function Landing({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  if ((await getSession()).userId) redirect("/app/repos");
  const raw = (await searchParams).error;
  const error = ERRORS[Array.isArray(raw) ? raw[0] : raw ?? ""];
  return (
    <Shell>
      <Card className="mt-10 max-w-2xl">
        <h1 className="text-4xl font-extrabold tracking-tight">Know what breaks before you release.</h1>
        <p className="mt-4 text-slate-300">Sign in with GitHub, connect a repository, and every pull request gets a ReleaseGuard check: the real diff, your verified defect history and real test results from your own GitHub Actions, turned into GO, REVIEW, NO_GO or INCOMPLETE.</p>
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
        <a href="/api/auth/login" className="mt-6 inline-block rounded-lg bg-accent px-5 py-3 font-semibold text-white">Sign in with GitHub</a>
        <p className="mt-3 text-xs text-slate-500">ReleaseGuard stores your GitHub id, login, name and avatar. It never stores your password or keeps your GitHub token.</p>
      </Card>
    </Shell>
  );
}
