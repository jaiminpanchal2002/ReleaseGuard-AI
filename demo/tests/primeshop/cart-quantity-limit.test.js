const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { createCart, addItem, MAX_QTY } = app("cart");

test("quantity outside 1..MAX_QTY is rejected", () => {
  assert.throws(() => addItem(createCart(), "TEE-01", 0));
  assert.throws(() => addItem(createCart(), "TEE-01", MAX_QTY + 1));
});
