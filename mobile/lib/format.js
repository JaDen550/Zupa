const fix2 = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

// All helpers take the display currency ('USD' | 'SLE') and exchange rate explicitly.
export function money(usd, currency, rate = 23.5) {
  const n = Number(usd) || 0;
  // The store shows Leones (Le) only for now. Prices are still kept in dollars internally, so the dollar view can come back later.
  return 'Le ' + (n * rate).toLocaleString('en-US', fix2);
}
export function moneyCompact(usd, currency, rate = 23.5) {
  const n = Number(usd) || 0;
  const v = n * rate;
  return v >= 1000 ? 'Le ' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : 'Le ' + Math.round(v);
}
export function secondCurrency(usd, currency, rate = 23.5) {
  return ''; // second currency hidden while the store is Leones only
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
export function fmtDay(iso) {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function fmtDate(iso) {
  const d = new Date(iso);
  return `${fmtDay(iso)}, ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export const stars = (r) => '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));

// Products sold in bundles / packs / cartons: "Bundle of 100".
export const unitNote = (x) => (x && x.unit ? x.unit.charAt(0).toUpperCase() + x.unit.slice(1) + ' of ' + (x.unitQty || 1) : '');

// Percentage off when a product was marked down (the server keeps the old price in wasPriceUSD).
export function dealPct(p) {
  return p && p.wasPriceUSD > p.priceUSD ? Math.round(((p.wasPriceUSD - p.priceUSD) / p.wasPriceUSD) * 100) : 0;
}
export function timeAgo(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
