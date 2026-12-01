const { priceCart } = require("./pricing");
const { reserve } = require("../inventory");
const { capture } = require("../payments");
const { createOrder } = require("../orders");

function checkout(cart, { coupon, card } = {}) {
  if (!cart.items.length) throw new Error("Cart is empty");
  const pricing = priceCart(cart, coupon);
  const payment = capture(pricing.total, card);
  reserve(cart.items);
  return createOrder({ items: cart.items, ...pricing, paymentId: payment.id, charged: payment.amount });
}

module.exports = { checkout };
