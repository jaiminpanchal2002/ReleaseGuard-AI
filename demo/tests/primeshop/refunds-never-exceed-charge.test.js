const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { checkout } = app("checkout/checkout");
const { refund } = app("refunds");

test("full refund never exceeds the amount charged", () => {
  const cart = addItem(createCart(), "TEE-01", 2);
  const order = checkout(cart, { coupon: { code: "QTY27", value: 27, perItem: true }, card: CARD });
  const r = refund(order.id, order.refundable);
  assert.ok(
    r.totalRefunded <= order.charged,
    `refund ${r.totalRefunded.toFixed(2)} exceeds captured charge ${order.charged.toFixed(2)} (order ${order.id})`
  );
});

test("refund above the refundable amount is rejected", () => {
  const order = checkout(addItem(createCart(), "CAP-03", 1), { card: CARD });
  assert.throws(() => refund(order.id, order.refundable + 1), /exceeds/);
});
