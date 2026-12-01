const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { listProducts } = app("products");

test("catalog lists priced products", () => {
  const items = listProducts();
  assert.ok(items.length > 0);
  assert.ok(items.every((p) => p.price > 0));
});
