const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { checkout } = app("checkout/checkout");
const { capture } = app("payments");

test("captured amount matches the order total", () => {
  const order = checkout(addItem(createCart(), "TEE-01", 2), { coupon: { code: "SAVE10", value: 10 }, card: CARD });
  assert.equal(order.charged, order.total);
});

test("declined card is not charged", () => {
  assert.throws(() => capture(20, "4000000000000002"), /declined/);
});
