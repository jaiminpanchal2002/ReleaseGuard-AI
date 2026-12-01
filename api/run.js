// GET /api/run?scenario=pr-142: runs the pipeline and streams each stage as server-sent events.
const os = require("node:os");
const path = require("node:path");
const { runRelease, listScenarios } = require("../demo/engine");

// /tmp is the only writable place on Vercel; each run gets its own folder inside it.
const RUNS = path.join(os.tmpdir(), "releaseguard-runs");

module.exports = async (req, res) => {
  const scenario = new URL(req.url, "http://localhost").searchParams.get("scenario");
  if (!listScenarios().some((s) => s.id === scenario)) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Unknown scenario" }));
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const send = (stage, data) => res.write(`event: ${stage}\ndata: ${JSON.stringify(data)}\n\n`);
  try {
    await runRelease(scenario, { onStage: send, pace: 900, runsDir: RUNS });
  } catch (e) {
    send("error", { message: e.message });
  } finally {
    res.end();
  }
};
