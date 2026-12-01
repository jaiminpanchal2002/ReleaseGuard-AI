const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { priceCart } = app("checkout/pricing");

test("coupon larger than the subtotal never makes the total negative", () => {
  const p = priceCart(addItem(createCart(), "CAP-03", 1), { code: "BIG50", value: 50 });
  assert.ok(p.total >= 0, `total was ${p.total}`);
});

test("per-item coupon is capped at the subtotal", () => {
  const p = priceCart(addItem(createCart(), "SOCK-04", 4), { code: "SOCKS15", value: 15, perItem: true });
  assert.ok(p.discount <= p.subtotal, `discount ${p.discount} exceeds subtotal ${p.subtotal}`);
});
