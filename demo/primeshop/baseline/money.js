// Round to cents so floating point never leaks into prices.
const round = (n) => Math.round(n * 100) / 100;
module.exports = { round };
