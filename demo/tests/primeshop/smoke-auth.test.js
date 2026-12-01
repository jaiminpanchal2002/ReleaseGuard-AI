const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { login } = app("auth");

test("registered user can log in", () => {
  assert.ok(login("ava@primeshop.test", "primeshop-demo").token);
});

test("wrong password is rejected", () => {
  assert.throws(() => login("ava@primeshop.test", "nope"), /Invalid/);
});
