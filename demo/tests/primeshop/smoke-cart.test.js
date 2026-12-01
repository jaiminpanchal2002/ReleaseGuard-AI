const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem, subtotal } = app("cart");

test("adding items updates the subtotal", () => {
  const cart = addItem(addItem(createCart(), "TEE-01", 2), "CAP-03", 1);
  assert.equal(subtotal(cart), 110);
});
