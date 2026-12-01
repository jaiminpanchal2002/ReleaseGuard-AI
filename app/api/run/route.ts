import os from "node:os";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runRelease, listScenarios } = require("../../../demo/engine");

export const runtime = "nodejs";
export const maxDuration = 60;

export function GET(req: Request) {
  const scenario = new URL(req.url).searchParams.get("scenario");
  if (!listScenarios().some((s: { id: string }) => s.id === scenario)) return Response.json({ error: "Unknown scenario" }, { status: 400 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (stage: string, data: unknown) => controller.enqueue(enc.encode(`event: ${stage}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        await runRelease(scenario, { onStage: send, pace: 900, runsDir: path.join(os.tmpdir(), "releaseguard-runs") });
      } catch (e) {
        send("error", { message: (e as Error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
}
