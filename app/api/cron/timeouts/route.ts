import { githubPort } from "@/lib/github/client";
import { dbStore } from "@/lib/db/queries";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";

export const runtime = "nodejs";
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const n = await expireStaleAnalyses({ gh: githubPort, store: dbStore, appUrl: process.env.APP_URL!, now: () => new Date() });
  return Response.json({ expired: n });
}
