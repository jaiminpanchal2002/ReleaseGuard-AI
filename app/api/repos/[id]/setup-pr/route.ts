import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth/session";
import { repoForUser } from "@/lib/db/queries";
import { listRepoPaths, openSetupPr, githubPort } from "@/lib/github/client";
import { starterConfig } from "@/lib/config/starter";
import { WORKFLOW_FILE } from "@/lib/pipeline/ports";

export const runtime = "nodejs";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  const id = Number((await params).id);
  const repo = s.userId && Number.isInteger(id) && id > 0 ? await repoForUser(s.userId, id) : null;
  if (!repo) return new Response("not found", { status: 404 });
  try {
    const files: Record<string, string> = {};
    if (!(await githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch))) files[".releaseguard.yml"] = starterConfig(await listRepoPaths(repo));
    if (!(await githubPort.getFileText(repo, WORKFLOW_FILE, repo.defaultBranch))) files[WORKFLOW_FILE] = fs.readFileSync(path.join(process.cwd(), "templates", "releaseguard-workflow.yml"), "utf8");
    if (!Object.keys(files).length) return NextResponse.redirect(new URL(`/app/repos/${repo.id}`, process.env.APP_URL), 303);
    return NextResponse.redirect(await openSetupPr(repo, files), 303);
  } catch (e) {
    console.error("setup PR failed", e);
    return new Response("Could not open the setup pull request. Check that the ReleaseGuard app has Contents, Pull requests and Workflows write access.", { status: 502 });
  }
}
