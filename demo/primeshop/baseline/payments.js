// Fake payment gateway: no real money moves. Test cards start with 4242.
const captures = [];

function capture(amount, card) {
  if (!(amount > 0)) throw new Error(`Invalid capture amount ${amount}`);
  if (!/^4242\d{12}$/.test(String(card))) throw new Error("Card declined");
  const payment = { id: `pay_${captures.length + 1}`, amount };
  captures.push(payment);
  return payment;
}

const listCaptures = () => captures.map((c) => ({ ...c }));

module.exports = { capture, listCaptures };
