const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { checkout } = app("checkout/checkout");

test("checkout without coupon charges the subtotal", () => {
  const order = checkout(addItem(createCart(), "HOOD-02", 1), { card: CARD });
  assert.equal(order.charged, 80);
  assert.equal(order.total, 80);
});
