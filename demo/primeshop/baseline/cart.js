const { getProduct } = require("./products");
const { round } = require("./money");

const MAX_QTY = 10;

const createCart = () => ({ items: [] });

function addItem(cart, sku, qty = 1) {
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new Error(`Quantity must be 1-${MAX_QTY}`);
  const { price } = getProduct(sku);
  cart.items.push({ sku, price, qty });
  return cart;
}

const subtotal = (cart) => round(cart.items.reduce((s, i) => s + i.price * i.qty, 0));
const quantity = (cart) => cart.items.reduce((s, i) => s + i.qty, 0);

module.exports = { createCart, addItem, subtotal, quantity, MAX_QTY };
