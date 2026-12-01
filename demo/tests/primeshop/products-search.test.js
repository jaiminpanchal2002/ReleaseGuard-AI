const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { search } = app("products");

test("search is case-insensitive", () => {
  assert.deepEqual(search("HOODIE").map((p) => p.sku), ["HOOD-02"]);
});
