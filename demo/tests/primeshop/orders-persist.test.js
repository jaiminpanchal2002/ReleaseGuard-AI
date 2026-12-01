const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { checkout } = app("checkout/checkout");
const { getOrder } = app("orders");

test("placed order can be read back with its totals", () => {
  const order = checkout(addItem(createCart(), "CAP-03", 2), { card: CARD });
  const saved = getOrder(order.id);
  assert.equal(saved.total, 40);
  assert.equal(saved.items.length, 1);
});
