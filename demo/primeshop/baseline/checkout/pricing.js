const { subtotal } = require("../cart");
const { round } = require("../money");

// A coupon takes a flat amount off the order: { code, value }.
function priceCart(cart, coupon) {
  const sub = subtotal(cart);
  const discount = coupon ? Math.min(coupon.value, sub) : 0;
  const total = round(sub - discount);
  return { subtotal: sub, discount, total, refundable: total };
}

module.exports = { priceCart };
