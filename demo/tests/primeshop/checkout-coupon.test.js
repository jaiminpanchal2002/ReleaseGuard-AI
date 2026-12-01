const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { priceCart } = app("checkout/pricing");

test("flat coupon takes its value off the order", () => {
  const p = priceCart(addItem(createCart(), "TEE-01", 2), { code: "SAVE10", value: 10 });
  assert.equal(p.discount, 10);
  assert.equal(p.total, 80);
});
