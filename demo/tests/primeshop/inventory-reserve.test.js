const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem } = app("cart");
const { checkout } = app("checkout/checkout");
const { available } = app("inventory");

test("checkout decrements stock", () => {
  const before = available("HOOD-02");
  checkout(addItem(createCart(), "HOOD-02", 2), { card: CARD });
  assert.equal(available("HOOD-02"), before - 2);
});
