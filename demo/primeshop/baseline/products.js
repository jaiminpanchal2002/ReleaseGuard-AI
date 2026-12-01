const CATALOG = [
  { sku: "TEE-01", name: "Cotton T-shirt", price: 45 },
  { sku: "HOOD-02", name: "Fleece Hoodie", price: 80 },
  { sku: "CAP-03", name: "Baseball Cap", price: 20 },
  { sku: "SOCK-04", name: "Running Socks", price: 12.5 },
];

const listProducts = () => CATALOG.map((p) => ({ ...p }));

function getProduct(sku) {
  const p = CATALOG.find((x) => x.sku === sku);
  if (!p) throw new Error(`Unknown product ${sku}`);
  return { ...p };
}

const search = (q) => listProducts().filter((p) => p.name.toLowerCase().includes(String(q).toLowerCase()));

module.exports = { listProducts, getProduct, search };
