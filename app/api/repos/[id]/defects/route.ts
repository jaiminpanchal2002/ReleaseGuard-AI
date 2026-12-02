import { NextResponse } from "next/server";
import { getSession, sameOrigin } from "@/lib/auth/session";
import { insertDefects, repoForUser, updateDefect, verifyDefect } from "@/lib/db/queries";
import { parseConfig } from "@/lib/config/schema";
import { CONFIG_FILE } from "@/lib/pipeline/ports";
import { githubPort, listClosedBugIssues } from "@/lib/github/client";
import { defectsFromIssues, defectsFromUpload } from "@/lib/defects/import";

export const runtime = "nodejs";
const MAX_FILE = 2 * 1024 * 1024;
const MAX_BODY = 2_200_000;
const SEVERITIES = ["critical", "high", "medium", "low"] as const;
type Severity = (typeof SEVERITIES)[number];

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return new Response("forbidden", { status: 403 });
  const s = await getSession();
  const id = Number((await params).id);
  if (!s.userId || !s.login || !Number.isInteger(id) || id <= 0) return new Response("not found", { status: 404 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return new Response("File is larger than 2 MB", { status: 413 });
  const form = await req.formData();
  const action = String(form.get("action"));
  try {
    const repo = await repoForUser(s.userId, id);
    if (!repo) return new Response("not found", { status: 404 });
    if (action === "import-issues") {
      const cfg = await githubPort.getFileText(repo, CONFIG_FILE, repo.defaultBranch);
      const parsed = cfg ? parseConfig(cfg) : null;
      if (parsed && !parsed.ok) return new Response(`${CONFIG_FILE} is not valid. Fix it, then import again.\n${parsed.errors.join("\n")}`, { status: 400 });
      const modules = parsed?.ok ? Object.keys(parsed.config.moduleMap.consumers) : [];
      await insertDefects(repo.id, defectsFromIssues(await listClosedBugIssues(repo), modules));
    } else if (action === "upload") {
      const file = form.get("file");
      if (!(file instanceof File)) return new Response("Choose a CSV or JSON file", { status: 400 });
      if (file.size > MAX_FILE) return new Response("File is larger than 2 MB", { status: 413 });
      const r = defectsFromUpload(await file.text(), file.name.toLowerCase().endsWith(".json") ? "json" : "csv");
      if (!r.ok) return new Response(`Upload rejected:\n${r.errors.join("\n")}`, { status: 400 });
      await insertDefects(repo.id, r.rows);
    } else if (action === "edit") {
      // Only unverified defects can be edited; verifying locks the guess that BugDNA will use.
      const defectId = Number(form.get("defectId"));
      const moduleName = String(form.get("module") ?? "").trim();
      const severity = String(form.get("severity") ?? "") as Severity;
      if (!Number.isInteger(defectId) || defectId <= 0) return new Response("bad defect id", { status: 400 });
      if (!/^[\w-]{1,64}$/.test(moduleName)) return new Response("Module names may only contain letters, digits, _ and -", { status: 400 });
      if (!SEVERITIES.includes(severity)) return new Response("Severity must be critical, high, medium or low", { status: 400 });
      await updateDefect(repo.id, defectId, { module: moduleName, severity });
    } else if (action === "verify") {
      const defectId = Number(form.get("defectId"));
      if (!Number.isInteger(defectId) || defectId <= 0) return new Response("bad defect id", { status: 400 });
      await verifyDefect(repo.id, defectId, s.login);
    } else return new Response("unknown action", { status: 400 });
    return NextResponse.redirect(new URL(`/app/repos/${repo.id}#defects`, process.env.APP_URL), 303);
  } catch (e) {
    console.error("defect action failed", action, e);
    return new Response("Could not complete that action. Please try again.", { status: 502 });
  }
}
