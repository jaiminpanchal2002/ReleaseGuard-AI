import { liveDeps } from "@/lib/pipeline/live";
import { expireStaleAnalyses } from "@/lib/pipeline/timeouts";

export const runtime = "nodejs";
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("unauthorized", { status: 401 });
  const n = await expireStaleAnalyses(liveDeps());
  return Response.json({ expired: n });
}
