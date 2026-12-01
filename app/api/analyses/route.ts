import { NextResponse } from "next/server";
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
  try {
    const found = await repoByFullName(pr.fullName);
    const repo = found && (await repoForUser(s.userId, found.id));
    if (!repo) return new Response("That repository is not connected to your ReleaseGuard account.", { status: 404 });
    const row = await startAnalysis({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() }, { repo, prNumber: pr.prNumber, trigger: "manual" });
    return NextResponse.redirect(new URL(`/app/analyses/${row.id}`, process.env.APP_URL), 303);
  } catch (e) {
    console.error("manual analysis failed", e);
    return new Response("Could not start the analysis. Check that the pull request exists and that the ReleaseGuard app can read it, then try again.", { status: 502 });
  }
}
