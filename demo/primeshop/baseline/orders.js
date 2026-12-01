const orders = new Map();

function createOrder(order) {
  const id = `PS-${1041 + orders.size}`;
  const saved = { id, refunded: 0, ...order };
  orders.set(id, saved);
  return { ...saved };
}

function getOrder(id) {
  const o = orders.get(id);
  if (!o) throw new Error(`Unknown order ${id}`);
  return o;
}

module.exports = { createOrder, getOrder };
