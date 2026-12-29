// Text of an XML file as it reads: &amp; and the like, &#8482; and &#x2122;. undefined stays undefined.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s?.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (_, x, d, n) => (n ? NAMED[n.toLowerCase()] : String.fromCodePoint(x ? parseInt(x, 16) : Number(d))));

module.exports = { unescape };
