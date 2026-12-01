import fs from "node:fs";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { listScenarios } = require("../../../demo/engine");

export const runtime = "nodejs";
const data = (f: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), "demo", "data", f), "utf8"));

export function GET() {
  const defects = data("defects.json") as { verified: boolean }[];
  return Response.json({
    scenarios: listScenarios(),
    consumers: data("modules.json").consumers,
    testsTotal: data("tests.json").length,
    defects: { total: defects.length, verified: defects.filter((d) => d.verified).length },
  });
}
