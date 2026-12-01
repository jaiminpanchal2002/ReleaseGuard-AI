// GET /api/bootstrap: scenarios and catalogue counts for the demo UI.
const fs = require("node:fs");
const path = require("node:path");
const { listScenarios } = require("../demo/engine");

const data = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "demo", "data", f), "utf8"));

module.exports = (req, res) => {
  const defects = data("defects.json");
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    scenarios: listScenarios(),
    consumers: data("modules.json").consumers,
    testsTotal: data("tests.json").length,
    defects: { total: defects.length, verified: defects.filter((d) => d.verified).length },
  }));
};
