// Loads PrimeShop modules from the build under test (set by the ReleaseGuard runner).
const path = require("node:path");
const dir = process.env.PRIMESHOP_DIR || path.join(__dirname, "../../primeshop/baseline");
module.exports = (mod) => require(path.join(dir, mod));
