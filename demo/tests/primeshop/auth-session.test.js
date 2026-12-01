const test = require("node:test");
const assert = require("node:assert/strict");
const app = require("./_app");
const CARD = "4242424242424242";

const { login, currentUser, logout } = app("auth");

test("logout invalidates the session token", () => {
  const { token } = login("leo@primeshop.test", "primeshop-demo");
  assert.ok(currentUser(token));
  logout(token);
  assert.equal(currentUser(token), null);
});
