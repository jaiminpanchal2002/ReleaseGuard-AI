const stock = new Map([["TEE-01", 50], ["HOOD-02", 20], ["CAP-03", 30], ["SOCK-04", 100]]);

const available = (sku) => stock.get(sku) ?? 0;

function reserve(items) {
  for (const { sku, qty } of items) {
    if (available(sku) < qty) throw new Error(`Not enough stock for ${sku}`);
  }
  for (const { sku, qty } of items) stock.set(sku, available(sku) - qty);
}

module.exports = { available, reserve };
