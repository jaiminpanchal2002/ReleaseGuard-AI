const crypto = require("node:crypto");

const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
// Synthetic demo users only.
const USERS = new Map([
  ["ava@primeshop.test", { name: "Ava Synthetic", passwordHash: hash("primeshop-demo") }],
  ["leo@primeshop.test", { name: "Leo Synthetic", passwordHash: hash("primeshop-demo") }],
]);
const sessions = new Map();

function login(email, password) {
  const user = USERS.get(String(email).toLowerCase());
  if (!user || user.passwordHash !== hash(String(password))) throw new Error("Invalid email or password");
  const token = crypto.randomUUID();
  sessions.set(token, email);
  return { token, name: user.name };
}

function currentUser(token) {
  return sessions.get(token) || null;
}

function logout(token) {
  sessions.delete(token);
}

module.exports = { login, currentUser, logout };
