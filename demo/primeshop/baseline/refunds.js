const { getOrder } = require("./orders");
const { round } = require("./money");

function refund(orderId, amount) {
  const order = getOrder(orderId);
  if (!(amount > 0)) throw new Error("Refund amount must be positive");
  if (round(order.refunded + amount) > order.refundable) throw new Error("Refund exceeds refundable amount");
  order.refunded = round(order.refunded + amount);
  return { orderId, amount, totalRefunded: order.refunded };
}

module.exports = { refund };
