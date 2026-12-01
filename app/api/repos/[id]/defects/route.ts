import YAML from "yaml";
import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth/session";
import { insertDefects, repoForUser, verifyDefect } from "@/lib/db/queries";
import { githubPort, listClosedBugIssues } from "@/lib/github/client";
import { defectsFromIssues, defectsFromUpload } from "@/lib/defects/import";

export const runtime = "nodejs";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  const repo = s.userId ? await repoForUser(s.userId, Number((await params).id)) : null;
  if (!repo || !s.login) return new Response("not found", { status: 404 });
  const form = await req.formData();
  const action = String(form.get("action"));
  if (action === "import-issues") {
    const cfg = await githubPort.getFileText(repo, ".releaseguard.yml", repo.defaultBranch);
    const modules = cfg ? Object.keys((YAML.parse(cfg)?.modules ?? {}) as object) : [];
    await insertDefects(repo.id, defectsFromIssues(await listClosedBugIssues(repo), modules));
  } else if (action === "upload") {
    const file = form.get("file");
    if (!(file instanceof File)) return new Response("Choose a CSV or JSON file", { status: 400 });
    const r = defectsFromUpload(await file.text(), file.name.toLowerCase().endsWith(".json") ? "json" : "csv");
    if (!r.ok) return new Response(`Upload rejected:\n${r.errors.join("\n")}`, { status: 400 });
    await insertDefects(repo.id, r.rows);
  } else if (action === "verify") {
    await verifyDefect(repo.id, Number(form.get("defectId")), s.login);
  } else return new Response("unknown action", { status: 400 });
  return NextResponse.redirect(new URL(`/app/repos/${repo.id}#defects`, process.env.APP_URL), 303);
}
