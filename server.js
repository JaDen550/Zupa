/* ZUPA server — REST API + static frontend */
// With DATABASE_URL set (Neon), start.js pulls the data first and then loads this file again.
if (require('./storage').enabled() && !global.__zupaReady) { require('./start'); return; }
const storage = global.__zupaStorage || null;
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
if (typeof app.set === 'function') app.set('trust proxy', 1);   // behind Render's proxy: real visitor IPs for rate limits
if (typeof app.disable === 'function') app.disable('x-powered-by');   // don't advertise the framework to scanners
app.use((req, res, next) => {  // basic hardening headers
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'data', 'db.json');

// CORS so the mobile app (and Expo web preview) can call the API
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use('/api/admin/upload', express.json({ limit: '8mb' }));
app.use('/api/admin/products/bulk', express.json({ limit: '3mb' }));
// Where Monime sends the customer after paying or cancelling. Monime may use GET or POST and mangles '#' in addresses, so this plain
// address answers with a small page that moves them on. It sits before the JSON parser so an odd request body can never make it hang.
function payReturn(req, res) {
  const order = String((req.query && req.query.order) || '');
  const ok = /^[A-Za-z0-9-]{3,30}$/.test(order);
  const paid = !!(req.query && req.query.paid);
  const to = !ok ? '/#/orders' : paid ? `/#/order/${order}?paid=1` : '/#/shop';
  const flash = paid || !ok ? '' : 'Payment cancelled. Your items are still in your cart.';
  if (req.query && req.query.app) {
    // The customer paid from the ZUPA app: send them back into the app (custom address), with a button as a fallback.
    const deep = `zupa://pay-return?order=${ok ? order : ''}&${paid ? 'paid=1' : 'cancelled=1'}`;
    res.statusCode = 302;
    res.setHeader('Location', deep);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZUPA</title></head><body style="font-family:Arial,sans-serif;text-align:center;padding:60px 20px;color:#333"><p>${paid ? 'Thank you! Your payment is being confirmed.' : 'Payment cancelled.'}</p><p><a href="${deep}" style="display:inline-block;background:#e8590c;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:10px">Return to the ZUPA app</a></p></body></html>`);
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZUPA</title>
<meta http-equiv="refresh" content="1;url=${to}"></head><body style="font-family:Arial,sans-serif;text-align:center;padding:60px 20px;color:#333">
<p>Taking you back to ZUPA…</p><p><a href="${to}">Tap here if nothing happens</a></p>
<script>try{${flash ? `sessionStorage.setItem('zupa_flash',${JSON.stringify(flash)});` : ''}}catch(e){}location.replace(${JSON.stringify(to)});</script></body></html>`);
}
app.get('/pay/return', payReturn);
app.post('/pay/return', payReturn);
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { if (req.url && req.url.startsWith('/api/monime/webhook')) req.rawBody = buf.toString('utf8'); } }));
app.use(express.static(path.join(__dirname, 'public'), { etag: true, setHeaders: (res, p) => res.setHeader('Cache-Control', /[\\/](images|uploads)[\\/]/.test(p) ? 'public, max-age=604800' : 'no-cache') }));
// Device recognition (used to give each coupon one use per device): a random id kept in a cookie, plus the id the page keeps in its own storage.
function deviceIdsOf(req) {
  const out = [];
  const ck = /(?:^|;\s*)zdev=([A-Za-z0-9]{16,64})/.exec(String(req.headers.cookie || ''));
  if (ck) out.push(ck[1]);
  const h = String(req.headers['x-device-id'] || '');
  if (/^[A-Za-z0-9]{16,64}$/.test(h) && !out.includes(h)) out.push(h);
  return out;
}
app.use((req, res, next) => {
  if (!/(?:^|;\s*)zdev=/.test(String(req.headers.cookie || '')) && req.path.startsWith('/api/')) {
    res.setHeader('Set-Cookie', `zdev=${crypto.randomBytes(16).toString('hex')}; Path=/; Max-Age=63072000; HttpOnly; SameSite=Lax${req.secure ? '; Secure' : ''}`);
  }
  next();
});
const phoneKey = (p) => String(p || '').replace(/\D/g, '').slice(-8);
// A coupon can be used once per customer: the same account, the same device or the same delivery phone number counts as the same customer. Cancelled orders free the coupon again.
function couponUsedBy(code, userId, devIds, phone) {
  const pk = phoneKey(phone);
  return db.orders.find((o) => o.coupon && String(o.coupon).toUpperCase() === String(code).toUpperCase() && o.status !== 'cancelled'
    && (o.userId === userId || (o.deviceIds || []).some((d) => devIds.includes(d)) || (pk.length >= 7 && phoneKey(o.address && o.address.phone) === pk)));
}

/* ---------------- DB ---------------- */
let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch (e) {
  console.error('data/db.json missing — run: node seed.js');
  process.exit(1);
}
function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  if (storage) storage.push(db); // also saved to Neon
}
if (storage) {
  // lets storage.js merge in changes that another copy of the server made in Neon (never overwrite them)
  storage.bind(() => db, (fresh) => {
    for (const k of Object.keys(db)) delete db[k];
    Object.assign(db, fresh);
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  });
  app.use('/api', (req, res, next) => { storage.refresh().then(() => next(), () => next()); });
}
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
// Dollar amounts are kept very precise. Rounding them to cents made Leone totals drift (Le 200 showed as Le 199.99).
const roundUSD = (n) => Math.round(n * 1e8) / 1e8;
const uid = (p) => p + '-' + crypto.randomBytes(5).toString('hex').toUpperCase();

/* One-time data upgrades for databases created by older versions */
const TBT = 'TBT (The Bold Tribe)';
if (!db.settings.categories.includes(TBT)) { db.settings.categories.push(TBT); save(); }

// Delivery tracking: each event = where the package is, plus date & time
const STATUS_TRACK = {
  awaiting_payment: ['Order placed', 'ZUPA store, Freetown'],
  paid: ['Payment received', 'ZUPA store, Freetown'],
  processing: ['Order is being packed', 'ZUPA warehouse, Freetown'],
  shipped: ['Package handed to delivery rider', 'ZUPA dispatch, Freetown'],
  delivered: ['Package delivered', null],
  cancelled: ['Order cancelled', null]
};
function addTrack(o, status, location, note, atIso) {
  if (!Array.isArray(o.tracking)) o.tracking = [];
  o.tracking.push({ id: uid('TRK'), status, location: location || '', note: note || '', at: atIso || new Date().toISOString() });
}
function trackForStatus(o, status) {
  const [note, loc] = STATUS_TRACK[status] || ['Status updated', ''];
  addTrack(o, status, status === 'delivered' ? (o.address && (o.address.line1 + ', ' + o.address.city)) : loc, note);
}
// Estimated delivery windows (hours from now). Chosen by the admin when marking an order as shipped.
const ETA_PRESETS = {
  '2h': [1, 2, 'Within 2 hours'], '4h': [2, 4, 'Within 4 hours'], '1d': [12, 24, 'Within 1 day'],
  '1-2d': [24, 48, '1–2 days'], '2-3d': [48, 72, '2–3 days'], '3-5d': [72, 120, '3–5 days']
};
function setEta(o, spec, who) {
  const now = Date.now();
  let from, to;
  if (spec && spec.from && spec.to && !isNaN(Date.parse(spec.from)) && !isNaN(Date.parse(spec.to))) {
    from = Date.parse(spec.from); to = Date.parse(spec.to);
    if (to < from) [from, to] = [to, from];
  } else {
    const key = ETA_PRESETS[spec && spec.preset] ? spec.preset : (/freetown/i.test((o.address && o.address.city) || '') ? '1d' : '2-3d');
    from = now + ETA_PRESETS[key][0] * 3600000; to = now + ETA_PRESETS[key][1] * 3600000;
  }
  o.eta = { from: new Date(from).toISOString(), to: new Date(to).toISOString(), setAt: new Date(now).toISOString(), setBy: who || '' };
}
let _migrated = false;
for (const o of db.orders) {
  if (!Array.isArray(o.tracking)) {
    o.tracking = [];
    addTrack(o, 'awaiting_payment', STATUS_TRACK.awaiting_payment[1], STATUS_TRACK.awaiting_payment[0], o.createdAt);
    if (o.status !== 'awaiting_payment') trackForStatus(o, o.status);
    _migrated = true;
  }
}
if (_migrated) save();

// Multi-admin: every admin has their own account; the first one is the owner.
if (!Array.isArray(db.audit)) db.audit = [];
const _admins = db.users.filter((u) => u.role === 'admin');
if (_admins.length && !_admins.some((u) => u.adminRole === 'owner')) { _admins[0].adminRole = 'owner'; }
_admins.forEach((u) => { if (!u.adminRole) u.adminRole = 'admin'; if (u.active == null) u.active = true; });
// Products created before multi-admin are attributed to the owner so every product has an admin ID.
const _owner = _admins.find((u) => u.adminRole === 'owner');
if (_owner) db.products.forEach((p) => { if (!p.createdById) { p.createdById = _owner.id; p.createdByName = _owner.name; p.legacyOwner = true; } });
save();

// Le is the source of truth for prices, shipping fee and free-delivery threshold; USD is derived from today's rate.
const _r0 = db.settings.exchangeRate;
db.products.forEach((p) => { if (p.priceSLE == null) p.priceSLE = round2(p.priceUSD * _r0); });
if (db.settings.shippingFeeSLE == null) db.settings.shippingFeeSLE = round2(db.settings.shippingFeeUSD * _r0);
if (db.settings.freeShippingOverSLE == null) db.settings.freeShippingOverSLE = round2(db.settings.freeShippingOverUSD * _r0);
// Delivery areas: each has its own fee, and optionally its own "free delivery over" amount (0 = never free).
// The first area is the default and keeps the old single shipping fee, so nothing changes until the owner adds areas.
if (!Array.isArray(db.settings.deliveryZones) || !db.settings.deliveryZones.length) {
  db.settings.deliveryZones = [{ name: 'Freetown', feeSLE: db.settings.shippingFeeSLE, freeOverSLE: db.settings.freeShippingOverSLE }];
}
// Free delivery is one store-wide rule: orders at or above this amount ship free everywhere (set to Le 3,500 once).
if (db.settings.beta === undefined) db.settings.beta = true;   // shows the Beta tag and Feedback button
if (!db.freeOverV2) { db.settings.freeShippingOverSLE = 3500; db.freeOverV2 = true; }
if (!Array.isArray(db.settings.rateHistory)) db.settings.rateHistory = [{ at: new Date().toISOString(), rate: _r0, by: 'system' }];
db.orders.forEach((o) => { if (!o.exchangeRate) o.exchangeRate = _r0; });
db.payments.forEach((x) => { if (!x.exchangeRate) { const o = db.orders.find((q) => q.id === x.orderId); x.exchangeRate = (o && o.exchangeRate) || _r0; } });
function applyRate() {
  const r = db.settings.exchangeRate;
  db.products.forEach((p) => { p.priceUSD = roundUSD(p.priceSLE / r); if (p.wasPriceSLE > p.priceSLE) p.wasPriceUSD = roundUSD(p.wasPriceSLE / r); else { delete p.wasPriceSLE; delete p.wasPriceUSD; } });
  db.settings.shippingFeeUSD = roundUSD(db.settings.shippingFeeSLE / r);
  db.settings.freeShippingOverUSD = roundUSD(db.settings.freeShippingOverSLE / r);
  db.settings.deliveryZones.forEach((z) => { z.feeUSD = roundUSD(z.feeSLE / r); z.freeOverSLE = db.settings.freeShippingOverSLE; z.freeOverUSD = db.settings.freeShippingOverUSD; });
}
applyRate();
/* ---- Seasons: the designs live in the website code (THEMES in app.js); the owner picks which one is on, and when ---- */
const SEASON_THEMES = ['none', 'christmas'];   // add new theme ids here and in public/app.js THEMES
if (!db.settings.season || typeof db.settings.season !== 'object') {
  db.settings.season = { theme: 'christmas', enabled: true, start: '2026-12-01', end: '2027-01-02', headline: 'Merry Christmas from ZUPA', subline: 'Gifts for everyone you love, delivered to your door.', couponCode: '', couponPercent: 15, preview: false };
}
const todayStr = () => new Date().toISOString().slice(0, 10);
function seasonLive(s) {
  s = s || db.settings.season;
  if (!s || !s.theme || s.theme === 'none' || !s.enabled) return false;
  const t = todayStr();
  if (s.start && t < s.start) return false;
  if (s.end && t > s.end) return false;
  return true;
}
// The season's sale coupon only works while the season is live (not in preview, not before or after).
const couponClosed = (code) => { const s = db.settings.season; return !!(s && s.couponCode && String(code).toUpperCase() === s.couponCode && !seasonLive(s)); };
// Orders cancelled before this fix may still have payments waiting to be verified: close them.
db.payments.forEach((p) => { const o = db.orders.find((x) => x.id === p.orderId); if (o && o.status === 'cancelled' && ['pending', 'submitted'].includes(p.status)) { p.status = 'cancelled'; p.note = 'Order cancelled'; } });
// One-time cleanup of orders placed before dollar amounts were kept exact: snap every unit price, the shipping fee and the
// discount to whole cents of Leones, and rebuild the totals from them (so Le 200 x 3 reads Le 600.00, not Le 599.88).
if (!db.leSnapDone) {
  try {
    for (const o of db.orders) {
      const r = o.exchangeRate; if (!(r > 0) || !Array.isArray(o.items) || o.leSnapped) continue;
      const oldSub = o.subtotalUSD, oldTotal = o.totalUSD;
      o.items.forEach((it) => { if (it.priceUSD >= 0) it.priceUSD = roundUSD(round2(it.priceUSD * r) / r); });
      const sub = roundUSD(o.items.reduce((s, it) => s + it.priceUSD * it.qty, 0));
      const pct = o.discountUSD > 0 && oldSub > 0 ? (o.discountUSD / oldSub) * 100 : 0;
      const cp = o.coupon && db.coupons.find((c) => c.code === o.coupon);
      const disc = o.discountUSD > 0 ? roundUSD(round2(sub * r * (cp ? cp.percent : pct) / 100) / r) : 0;
      // the old shipping fee was rounded to cents of a dollar (up to 0.12 Le off): snap it to a fee we know, else to the nearest whole Le
      const rawShip = (o.shippingUSD || 0) * r;
      const knownFee = db.settings.deliveryZones.map((z) => z.feeSLE).find((f) => Math.abs(f - rawShip) <= 0.13);
      const shipLe = knownFee != null ? knownFee : Math.abs(rawShip - Math.round(rawShip)) <= 0.13 ? Math.round(rawShip) : round2(rawShip);
      const ship = roundUSD(shipLe / r);
      o.subtotalUSD = sub; o.discountUSD = disc; o.shippingUSD = ship; o.totalUSD = roundUSD(sub - disc + ship);
      o.leSnapped = true;
      db.payments.forEach((p) => { if (p.orderId === o.id && Math.abs(p.amountUSD - oldTotal) * r < 0.25) p.amountUSD = o.totalUSD; });
    }
  } catch (e) { console.error('[ZUPA] order cleanup skipped:', e.message); }
  db.leSnapDone = true;
}
// Where customers send money. Filled in by the store owner under Admin -> Settings (never kept in the code).
if (!db.settings.paymentDetails || typeof db.settings.paymentDetails !== 'object') {
  db.settings.paymentDetails = { bank: { bankName: '', accountName: '', accountNumber: '', branch: '' }, momo: [] };
}
if (!Array.isArray(db.settings.paymentDetails.momo)) db.settings.paymentDetails.momo = [];
if (!db.settings.paymentDetails.bank) db.settings.paymentDetails.bank = { bankName: '', accountName: '', accountNumber: '', branch: '' };
// Sizes: wearable products (shirts, jerseys, gloves, shoes...) get a size picker in the store.
const SHOE_RE = /\b(sneakers?|shoes?|boots?|sandals?|slippers?|loafers?|heels?|trainers?)\b/i;
const WEAR_RE = /\b(t-?shirts?|shirts?|tees?|jerseys?|hoodies?|sweaters?|jackets?|trousers?|pants?|jeans?|shorts?|dress(es)?|skirts?|outfits?|gowns?|suits?|vests?|coats?|kaftans?|dashikis?|wax print|gloves?|socks?|leggings?|tracksuits?|sleeves?|wear|uniforms?|apparel|clothing|clothes)\b/i;
function suggestSizes(p) {
  const t = String((p && p.name) || '');
  if (SHOE_RE.test(t)) return ['38', '39', '40', '41', '42', '43', '44', '45'];
  if (WEAR_RE.test(t)) return ['S', 'M', 'L', 'XL', 'XXL'];
  return [];
}
function cleanSizes(v) {
  const parts = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,\/|;\n]+/);
  const out = [];
  for (const x of parts) {
    const t = String(x).trim().toUpperCase();
    if (/^[A-Z0-9.\-]{1,8}$/.test(t) && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 14);
}
db.products.forEach((p) => { if (!Array.isArray(p.sizes)) p.sizes = suggestSizes(p); });
// Extra photos of a product (on a model, other angles). Only our own upload paths or https links are accepted.
function cleanGallery(v) {
  const arr = Array.isArray(v) ? v : [];
  const out = [];
  for (const x of arr) {
    const t = String(x || '').trim();
    if (/^(uploads|images)\/[A-Za-z0-9._-]{1,80}$/.test(t) || /^https:\/\/[^\s"'<>]{4,480}$/.test(t)) { if (!out.includes(t)) out.push(t); }
  }
  return out.slice(0, 8);
}
db.products.forEach((p) => { if (!Array.isArray(p.gallery)) p.gallery = []; });
// Selling unit: some products are sold in bundles, packs, cartons... (e.g. party wrist passes: 1 bundle = 100 passes).
// The price and the stock are per unit (per bundle), and "unitQty" says how many pieces are inside.
const UNITS = ['bundle', 'pack', 'box', 'carton', 'dozen', 'set'];
function cleanUnit(unit, qty) {
  const u = String(unit || '').trim().toLowerCase();
  if (!UNITS.includes(u)) return { unit: '', unitQty: 1 };
  const n = parseInt(qty, 10);
  return { unit: u, unitQty: n >= 1 && n <= 100000 ? n : (u === 'dozen' ? 12 : 1) };
}
db.products.forEach((p) => { if (p.unit == null) Object.assign(p, cleanUnit('', 1)); });
save();
const MOMO_PROVIDERS = ['Orange Money', 'Africell Money', 'QMoney'];
/* Payment methods customers can use today. Cash on delivery and bank transfer were retired: money must be in before we ship.
   Card payments (debit, credit, prepaid) need a licensed payment gateway: add 'card' here once the gateway integration is live. */
const ENABLED_METHODS = ['monime', 'momo'];   // 'monime' = hosted checkout (cards + mobile money), only offered while its keys are set
const monimeReady = () => !!(process.env.MONIME_TOKEN && process.env.MONIME_SPACE_ID);
const methodOn = (m) => m === 'momo' ? momoReady().length > 0 : m === 'monime' ? monimeReady() : false;
const bankReady = () => { const b = db.settings.paymentDetails.bank; return !!(b.bankName && b.accountName && b.accountNumber); };
const momoReady = () => db.settings.paymentDetails.momo.filter((m) => m.number && m.accountName);
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
function parsePaymentDetails(x) {
  if (!x || typeof x !== 'object') return { error: 'Invalid payment details.' };
  const b = x.bank || {};
  const bank = { bankName: clean(b.bankName, 60), accountName: clean(b.accountName, 80), accountNumber: clean(b.accountNumber, 40), branch: clean(b.branch, 60) };
  const some = bank.bankName || bank.accountName || bank.accountNumber;
  if (some && !(bank.bankName && bank.accountName && bank.accountNumber)) return { error: 'For bank transfers fill in the bank name, account name and account number, or leave all three empty.' };
  if (bank.accountNumber && !/^[A-Za-z0-9][A-Za-z0-9 \-\/]{3,39}$/.test(String(b.accountNumber).trim())) return { error: 'The bank account number may only contain letters, numbers, spaces and dashes.' };
  const momo = [];
  for (const m of Array.isArray(x.momo) ? x.momo : []) {
    const provider = MOMO_PROVIDERS.find((p) => p === m.provider);
    const number = clean(m.number, 20), accountName = clean(m.accountName, 80);
    if (!provider || (!number && !accountName)) continue;
    if (!/^\+?[0-9 ]{8,15}$/.test(number)) return { error: `Enter a valid ${provider} number (digits only, for example +232 76 123456).` };
    if (!accountName) return { error: `Enter the name the ${provider} number is registered under.` };
    if (momo.some((q) => q.provider === provider)) continue;
    momo.push({ provider, number, accountName });
  }
  return { value: { bank, momo } };
}
const mask = (v) => (v && v.length > 4 ? '****' + v.slice(-4) : '****');

function pub(p) {
  const { createdById, createdByName, updatedById, updatedByName, legacyOwner, views, ...rest } = p;
  return rest;
}
function logAudit(req, action, target) {
  db.audit.push({ at: new Date().toISOString(), adminId: req.user.id, adminName: req.user.name, action, target: String(target || '') });
  if (db.audit.length > 500) db.audit.splice(0, db.audit.length - 500);
}

const mailer = require('./mailer');
/* ---------------- Auth ---------------- */
function hashPw(pw, salt) {
  return crypto.scryptSync(pw, salt, 64).toString('hex');
}
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
const TOKEN_DAYS = 30;
// Only a hash of each token is stored, so a copy of db.json cannot be used to sign in as someone.
function tokenFor(userId, meta = {}) {
  const t = crypto.randomBytes(32).toString('hex');
  db.tokens[sha(t)] = { userId, createdAt: new Date().toISOString(), exp: Date.now() + TOKEN_DAYS * 86400000, ua: String(meta.ua || '').slice(0, 120) };
  return t;
}
function revokeUserTokens(userId, exceptHash) {
  for (const k of Object.keys(db.tokens)) if (db.tokens[k].userId === userId && k !== exceptHash) delete db.tokens[k];
}
function bearer(req) { return (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim(); }
function currentUser(req) {
  const t = bearer(req);
  if (!t) return null;
  const rec = db.tokens[sha(t)];
  if (!rec) return null;
  if (rec.exp < Date.now()) { delete db.tokens[sha(t)]; return null; }
  const u = db.users.find((x) => x.id === rec.userId);
  return u && u.active !== false && !u.deletedAt ? u : null;
}
// Old plain-text tokens (pre-hardening) are dropped: everyone signs in once more.
for (const k of Object.keys(db.tokens)) if (typeof db.tokens[k] !== 'object') delete db.tokens[k];

// Tiny in-memory rate limiter (per IP) for sign-in, sign-up and reset attempts
const _hits = new Map();
function limited(req, name, max, windowMs) {
  const key = name + ':' + (req.ip || req.socket.remoteAddress || 'x');
  const now = Date.now();
  const h = _hits.get(key);
  if (!h || h.reset < now) { _hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  return ++h.n > max;
}
setInterval(() => { const n = Date.now(); for (const [k, h] of _hits) if (h.reset < n) _hits.delete(k); }, 10 * 60000).unref();
// Overall brake on write requests (orders, reviews, payments...) so one visitor cannot flood the store
app.use('/api', (req, res, next) => (req.method !== 'GET' && req.method !== 'OPTIONS' && limited(req, 'writes', 240, 60000)) ? res.status(429).json({ error: 'Too many requests. Please slow down.' }) : next());
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function pwProblem(pw, isAdminAcct) {
  pw = String(pw || '');
  if (pw.length < (isAdminAcct ? 8 : 8)) return 'Password must be at least 8 characters.';
  if (pw.length > 100) return 'Password is too long.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use at least one letter and one number in your password.';
  return null;
}
// An admin still using one of the well-known starter passwords must change it before using the admin area.
const _weakMemo = new Map();
const STARTER_PWS = ['admin123', 'password', 'admin', '12345678'];
function weakAdmin(u) {
  if (!u || u.role !== 'admin' || !u.passwordHash || !u.salt) return false;
  const k = u.passwordHash;
  if (!_weakMemo.has(k)) _weakMemo.set(k, STARTER_PWS.some((p) => safeEq(hashPw(p, u.salt), u.passwordHash)));
  return _weakMemo.get(k);
}
function publicUser(u) {
  if (!u) return null;
  const { passwordHash, salt, reset, failedLogins, lockedUntil, viewed, ...rest } = u;
  if (weakAdmin(u)) rest.mustChangePassword = true;
  return rest;
}
function auth(req, res, next) {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.user = u;
  next();
}
function adminOnly(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  if (weakAdmin(req.user)) return res.status(403).json({ error: 'Please change the starter admin password first (Me > Change password).', code: 'weak-password' });
  next();
}

app.get('/api/health', (req, res) => res.json({ ok: true, store: db.settings.storeName }));

/* ---------------- Settings / Products (public) ---------------- */
const publicSettings = () => { const { rateHistory, alertEmail, ...rest } = db.settings; return { ...rest, seasonLive: seasonLive(), paymentMethods: ENABLED_METHODS.filter(methodOn), cardsEnabled: process.env.MONIME_CARDS === 'on', rateUpdatedAt: rateHistory.length ? rateHistory[rateHistory.length - 1].at : null }; };
app.get('/api/settings', (req, res) => res.json(publicSettings()));

app.get('/api/products', (req, res) => {
  const { search = '', category = '', sort = 'featured', max = '', featured = '' } = req.query;
  let list = db.products.filter((p) => p.active);
  if (featured === '1') list = list.filter((p) => p.featured);
  if (search) {
    const q = search.toLowerCase();
    list = list.filter((p) => (p.name + ' ' + p.description + ' ' + p.category).toLowerCase().includes(q));
  }
  if (category) list = list.filter((p) => p.category === category);
  if (max) list = list.filter((p) => p.priceUSD <= parseFloat(max));
  const withMeta = list.map((p) => ({
    ...pub(p),
    rating: p.reviews.length ? round2(p.reviews.reduce((s, r) => s + r.rating, 0) / p.reviews.length) : 0,
    reviewCount: p.reviews.length
  }));
  if (sort === 'price-asc') withMeta.sort((a, b) => a.priceUSD - b.priceUSD);
  else if (sort === 'price-desc') withMeta.sort((a, b) => b.priceUSD - a.priceUSD);
  else if (sort === 'newest') withMeta.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  else if (sort === 'rating') withMeta.sort((a, b) => b.rating - a.rating);
  else withMeta.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || b.rating - a.rating);
  res.json(withMeta);
});

/* "Frequently searched": what shoppers type into search (counted when they submit a search that finds something)
   plus how often a product page is opened. Used by the phone app's home screen. */
if (!Array.isArray(db.searchStats)) db.searchStats = [];
let viewTimer = null;
const lazySave = () => { if (!viewTimer) viewTimer = setTimeout(() => { viewTimer = null; save(); }, 30000); };
const withMeta = (p) => ({
  ...pub(p),
  rating: p.reviews.length ? round2(p.reviews.reduce((s, r) => s + r.rating, 0) / p.reviews.length) : 0,
  reviewCount: p.reviews.length
});
app.post('/api/search-log', (req, res) => {
  const term = String((req.body || {}).term || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  res.json({ ok: true });
  if (term.length < 2 || term.length > 30 || limited(req, 'searchlog', 40, 60 * 60000)) return;
  const hit = db.products.some((p) => p.active && (p.name + ' ' + p.category).toLowerCase().includes(term));
  if (!hit) return; // searches that find nothing are ignored, so nobody can fill the list with junk
  let row = db.searchStats.find((r) => r.term === term);
  if (!row) { row = { term, count: 0 }; db.searchStats.push(row); }
  row.count++; row.last = new Date().toISOString();
  if (db.searchStats.length > 200) { db.searchStats.sort((a, b) => b.count - a.count); db.searchStats.length = 150; }
  lazySave();
});
app.get('/api/home-feed', (req, res) => {
  const active = db.products.filter((p) => p.active);
  const terms = [...db.searchStats].sort((a, b) => b.count - a.count).slice(0, 8);
  const score = (p) => {
    const hay = (p.name + ' ' + p.category).toLowerCase();
    return (p.views || 0) + terms.reduce((s, t) => s + (hay.includes(t.term) ? t.count * 3 : 0), 0);
  };
  let trending = active.map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.p);
  for (const p of [...active].sort((a, b) => (b.featured - a.featured) || (new Date(b.createdAt) - new Date(a.createdAt)))) {
    if (trending.length >= 8) break;
    if (!trending.includes(p)) trending.push(p); // new shops with little data still get a full row
  }
  const newest = [...active].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 10);
  res.json({
    terms: terms.map((t) => t.term),
    trending: trending.slice(0, 10).map(withMeta),
    newest: newest.map(withMeta),
    featured: active.filter((p) => p.featured).slice(0, 10).map(withMeta)
  });
});
app.get('/api/products/:id', (req, res) => {
  const p = db.products.find((x) => x.id === req.params.id && x.active);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  p.views = (p.views || 0) + 1; lazySave();
  const me = currentUser(req);   // remember what a signed-in customer looked at, so we can tell them when it goes on sale
  if (me && me.role !== 'admin') {
    me.viewed = (me.viewed || []).filter((v) => v.id !== p.id);
    me.viewed.unshift({ id: p.id, at: new Date().toISOString() });
    if (me.viewed.length > 40) me.viewed.length = 40;
  }
  const rating = p.reviews.length ? round2(p.reviews.reduce((s, r) => s + r.rating, 0) / p.reviews.length) : 0;
  const related = db.products
    .filter((x) => x.active && x.category === p.category && x.id !== p.id)
    .slice(0, 4)
    .map((x) => ({ id: x.id, name: x.name, priceUSD: x.priceUSD, image: x.image, category: x.category }));
  res.json({ ...pub(p), rating, reviewCount: p.reviews.length, related });
});

/* ---------------- Auth routes ---------------- */
app.post('/api/auth/register', (req, res) => {
  if (limited(req, 'register', 10, 60 * 60000)) return res.status(429).json({ error: 'Too many sign-up attempts. Please try again later.' });
  const { name, password, phone } = req.body || {};
  const email = normEmail(req.body && req.body.email);
  if (!String(name || '').trim() || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  const pw = pwProblem(password); if (pw) return res.status(400).json({ error: pw });
  if (phone && !/^\+?[0-9 ]{8,15}$/.test(String(phone).trim())) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  if (db.users.find((u) => u.email.toLowerCase() === email)) return res.status(400).json({ error: 'An account with that email already exists. Try signing in.' });
  // Step 1 of 2: keep the sign-up pending and email a 6-digit code. The account only exists once the code is entered.
  const salt = crypto.randomBytes(16).toString('hex');
  const p = { name: String(name).trim().slice(0, 80), phone: String(phone || '').trim(), salt, passwordHash: hashPw(String(password), salt), createdAt: new Date().toISOString() };
  issueSignupCode(email, p);
  save();
  res.json({ verify: true, email, message: 'We sent a 6-digit code to ' + email + '.' });
});
db.pendingSignups = db.pendingSignups || {};
function issueSignupCode(email, p) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const now = Date.now();
  for (const k of Object.keys(db.pendingSignups)) if (db.pendingSignups[k].exp < now) delete db.pendingSignups[k];
  const prev = db.pendingSignups[email];
  db.pendingSignups[email] = { ...(p || prev), codeHash: sha(code + ':' + email), exp: now + 15 * 60000, tries: 0, sentAt: now, sends: (prev ? prev.sends || 1 : 0) + 1 };
  const rec = db.pendingSignups[email];
  if (mailer.configured()) mailer.sendMail({ to: email, ...mailer.verifyEmail(rec.name, code) }).catch((e) => console.error('[ZUPA] Could not send the verification email:', e.message));
  else console.log(`\n[ZUPA] Sign-up verification code for ${email}: ${code}  (valid 15 minutes)\n`);
}
app.post('/api/auth/verify', (req, res) => {
  if (limited(req, 'verify', 20, 60 * 60000)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  const email = normEmail(req.body && req.body.email);
  const code = String((req.body && req.body.code) || '').trim();
  const bad = { error: 'That code is incorrect or has expired. Check the code or request a new one.' };
  const p = db.pendingSignups[email];
  if (!p || p.exp < Date.now()) return res.status(400).json(bad);
  if (p.tries >= 5) { delete db.pendingSignups[email]; save(); return res.status(400).json({ error: 'Too many wrong codes. Please sign up again.' }); }
  if (!safeEq(sha(code + ':' + email), p.codeHash)) { p.tries++; save(); return res.status(400).json(bad); }
  if (db.users.find((u) => u.email.toLowerCase() === email)) { delete db.pendingSignups[email]; save(); return res.status(400).json({ error: 'An account with that email already exists. Try signing in.' }); }
  const user = { id: uid('u'), name: p.name, email, phone: p.phone, city: '', role: 'customer', salt: p.salt, passwordHash: p.passwordHash, createdAt: new Date().toISOString(), emailVerified: true };
  db.users.push(user);
  delete db.pendingSignups[email];
  const token = tokenFor(user.id, { ua: req.headers['user-agent'] });
  save();
  res.json({ user: publicUser(user), token });
});
app.post('/api/auth/resend', (req, res) => {
  if (limited(req, 'resend', 10, 60 * 60000)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  const email = normEmail(req.body && req.body.email);
  const p = db.pendingSignups[email];
  if (p && p.exp > Date.now()) {
    if (Date.now() - p.sentAt < 45000) return res.status(429).json({ error: 'Please wait a moment before asking for another code.' });
    if ((p.sends || 1) >= 5) return res.status(429).json({ error: 'Too many codes sent. Please sign up again later.' });
    issueSignupCode(email, null); save();
  }
  res.json({ ok: true, message: 'If that sign-up is waiting, a new code has been sent.' });
});

const MAX_FAILS = 5, LOCK_MIN = 15;
app.post('/api/auth/login', (req, res) => {
  if (limited(req, 'login', 30, 15 * 60000)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
  const email = normEmail(req.body && req.body.email);
  const password = String((req.body && req.body.password) || '').slice(0, 200);   // cap length so huge inputs cannot tie up the hasher
  const user = db.users.find((u) => u.email.toLowerCase() === email && !u.deletedAt);
  if (user && user.lockedUntil && user.lockedUntil > Date.now()) {
    const mins = Math.ceil((user.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({ error: `Too many wrong passwords. This account is locked for ${mins} more minute${mins === 1 ? '' : 's'}. You can also reset your password.` });
  }
  // always hash, so response time does not reveal whether the email exists
  const ok = user ? safeEq(hashPw(password, user.salt), user.passwordHash) : (hashPw(password, 'x'.repeat(32)), false);
  if (!user || !ok) {
    if (user) {
      user.failedLogins = (user.failedLogins || 0) + 1;
      if (user.failedLogins >= MAX_FAILS) { user.lockedUntil = Date.now() + LOCK_MIN * 60000; user.failedLogins = 0; }
      save();
    }
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  if (user.active === false) return res.status(403).json({ error: 'This account has been deactivated. Contact the store owner.' });
  user.failedLogins = 0; user.lockedUntil = null; user.lastLoginAt = new Date().toISOString();
  const token = tokenFor(user.id, { ua: req.headers['user-agent'] });
  save();
  res.json({ user: publicUser(user), token });
});

app.post('/api/auth/change-password', auth, (req, res) => {
  const { current, next } = req.body || {};
  if (!safeEq(hashPw(String(current || ''), req.user.salt), req.user.passwordHash)) return res.status(400).json({ error: 'Your current password is incorrect.' });
  const pw = pwProblem(next, req.user.role === 'admin'); if (pw) return res.status(400).json({ error: pw });
  req.user.salt = crypto.randomBytes(16).toString('hex');
  req.user.passwordHash = hashPw(String(next), req.user.salt);
  revokeUserTokens(req.user.id, sha(bearer(req))); // other devices are signed out, this one stays
  save();
  res.json({ ok: true });
});

/* Forgot password. With an email provider set up (see mailer.js) the 6-digit code is emailed.
   Without one, the code is printed in the server console instead (local testing only). */
/* Order alerts: the owner(s) get an email for every new order and every payment a customer submits, and the customer gets a
   confirmation. Never blocks or fails an order: errors are only logged (without any keys). */
const alertTargets = () => {
  const set = String(db.settings.alertEmail || process.env.ALERT_EMAIL || '').split(/[,;\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  if (set.length) return set;
  return db.users.filter((u) => u.adminRole === 'owner' && u.email && !u.deletedAt).map((u) => u.email).filter((e) => !/@zupa\.sl$/i.test(e));
};
function notify(kind, to, build) {
  if (!mailer.configured() || !to || (Array.isArray(to) && !to.length)) return;
  for (const addr of [].concat(to)) {
    let m; try { m = build(); } catch (e) { console.error('[ZUPA] Could not build the', kind, 'email:', e.message); return; }
    mailer.sendMail({ to: addr, ...m }).catch((e) => console.error('[ZUPA] Could not send the', kind, 'email:', e.message));
  }
}
app.post('/api/auth/forgot', (req, res) => {
  if (limited(req, 'forgot', 5, 60 * 60000)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  const email = normEmail(req.body && req.body.email);
  const user = db.users.find((u) => u.email.toLowerCase() === email && !u.deletedAt && u.active !== false);
  if (user) {
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    user.reset = { hash: sha(code + ':' + user.id), exp: Date.now() + 15 * 60000, tries: 0 };
    save();
    if (mailer.configured()) {
      // not awaited: the answer is the same, and equally fast, whether or not the account exists
      mailer.sendMail({ to: user.email, ...mailer.resetEmail(user.name, code) })
        .catch((e) => console.error('[ZUPA] Could not send the reset email:', e.message));
    } else {
      console.log(`\n[ZUPA] Password reset code for ${user.email}: ${code}  (valid 15 minutes)\n`);
    }
  }
  // same answer whether or not the account exists
  res.json({ ok: true, message: 'If that email has an account, a 6-digit reset code has been sent.' });
});
app.post('/api/auth/reset', (req, res) => {
  if (limited(req, 'reset', 20, 60 * 60000)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  const email = normEmail(req.body && req.body.email);
  const { code, password } = req.body || {};
  const bad = { error: 'That code is incorrect or has expired. Request a new one.' };
  const user = db.users.find((u) => u.email.toLowerCase() === email && !u.deletedAt);
  if (!user || !user.reset || user.reset.exp < Date.now()) return res.status(400).json(bad);
  const pw = pwProblem(password, user.role === 'admin'); if (pw) return res.status(400).json({ error: pw });
  if (user.reset.tries >= 5) { user.reset = null; save(); return res.status(400).json(bad); }
  if (!safeEq(sha(String(code || '').trim() + ':' + user.id), user.reset.hash)) { user.reset.tries++; save(); return res.status(400).json(bad); }
  user.salt = crypto.randomBytes(16).toString('hex');
  user.passwordHash = hashPw(String(password), user.salt);
  user.reset = null; user.failedLogins = 0; user.lockedUntil = null;
  revokeUserTokens(user.id);
  save();
  res.json({ ok: true });
});

const AVATAR_IDS = ['lion', 'elephant', 'leopard', 'parrot', 'chimp', 'turtle', 'fish', 'palm', 'sun', 'coffee', 'drum', 'star', 'heart', 'rocket', 'crown', 'flame'];
app.put('/api/auth/profile', auth, (req, res) => {
  const { name, phone, city, avatar, notifyDeals } = req.body || {};
  if (notifyDeals != null) req.user.notifyDeals = !!notifyDeals;
  if (avatar != null) {
    if (avatar !== '' && !AVATAR_IDS.includes(avatar)) return res.status(400).json({ error: 'Please choose one of the avatars.' });
    req.user.avatar = avatar;
  }
  if (name != null) { if (!String(name).trim()) return res.status(400).json({ error: 'Name cannot be empty.' }); req.user.name = String(name).trim().slice(0, 80); }
  if (phone != null) {
    if (phone && !/^\+?[0-9 ]{8,15}$/.test(String(phone).trim())) return res.status(400).json({ error: 'Please enter a valid phone number.' });
    req.user.phone = String(phone).trim();
  }
  if (city != null) req.user.city = String(city).trim().slice(0, 60);
  save();
  res.json({ user: publicUser(req.user) });
});

app.get('/api/auth/sessions', auth, (req, res) => {
  const mine = sha(bearer(req));
  res.json(Object.entries(db.tokens).filter(([, r]) => r.userId === req.user.id).map(([k, r]) => ({ createdAt: r.createdAt, device: r.ua || 'Unknown device', current: k === mine })));
});
app.post('/api/auth/logout-all', auth, (req, res) => {
  revokeUserTokens(req.user.id, sha(bearer(req)));
  save();
  res.json({ ok: true });
});

// Account deletion (required by Apple/Google). Orders are kept for the store's records but de-identified.
app.delete('/api/auth/account', auth, (req, res) => {
  if (req.user.role === 'admin') return res.status(400).json({ error: 'Admin accounts are removed by the store owner (Admins tab).' });
  if (!safeEq(hashPw(String((req.body || {}).password || ''), req.user.salt), req.user.passwordHash)) return res.status(400).json({ error: 'Incorrect password.' });
  const u = req.user;
  revokeUserTokens(u.id);
  u.name = 'Deleted customer'; u.email = `deleted-${u.id}@deleted.invalid`; u.phone = ''; u.city = '';
  u.passwordHash = ''; u.salt = ''; u.deletedAt = new Date().toISOString(); u.reset = null;
  save();
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  delete db.tokens[sha(bearer(req))];
  save();
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ user: publicUser(u) });
});

/* ---------------- Reviews ---------------- */
app.post('/api/products/:id/reviews', auth, (req, res) => {
  if (req.user.role === 'admin') return res.status(403).json({ error: 'Admin accounts cannot place orders or write reviews. Sign in with a customer account to shop.' });
  const p = db.products.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const { rating, comment } = req.body || {};
  const r = parseInt(rating, 10);
  if (!(r >= 1 && r <= 5)) return res.status(400).json({ error: 'Please choose a rating from 1 to 5.' });
  const existing = p.reviews.find((x) => x.userId === req.user.id);
  if (existing) return res.status(400).json({ error: 'You have already reviewed this product.' });
  const nameParts = String(req.user.name).trim().split(/\s+/);
  const userName = nameParts.length > 1 ? nameParts[0] + ' ' + nameParts[1][0] + '.' : nameParts[0];
  p.reviews.unshift({
    id: uid('r'), userId: req.user.id, userName,
    rating: r, comment: String(comment || '').slice(0, 500), createdAt: new Date().toISOString()
  });
  save();
  res.json({ ok: true, reviewCount: p.reviews.length });
});

/* ---------------- Orders ---------------- */
function orderByIdFor(req, id) {
  const o = db.orders.find((x) => x.id === id);
  if (!o) return null;
  if (req.user.role !== 'admin' && o.userId !== req.user.id) return null;
  return o;
}

app.get('/api/orders', auth, (req, res) => {
  const mine = db.orders.filter((o) => o.userId === req.user.id);
  mine.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(mine.map((o) => ({ ...o, payments: db.payments.filter((p) => p.orderId === o.id) })));
});

app.get('/api/orders/:id', auth, (req, res) => {
  const o = orderByIdFor(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  res.json({ ...o, payments: db.payments.filter((p) => p.orderId === o.id) });
});

app.post('/api/orders', auth, (req, res) => {
  if (req.user.role === 'admin') return res.status(403).json({ error: 'Admin accounts cannot place orders or write reviews. Sign in with a customer account to shop.' });
  const { items, address, paymentMethod, coupon, notes } = req.body || {};
  const method = ['monime', 'momo', 'bank', 'cod'].includes(paymentMethod) ? paymentMethod : null;
  if (!method) return res.status(400).json({ error: 'Please choose a payment method.' });
  if (!ENABLED_METHODS.includes(method) || !methodOn(method)) return res.status(400).json({ error: 'That payment method is not available right now. Please choose another one.' });
  // A customer who left an online payment unfinished and tries again gets a clean start: the old unpaid order is cancelled and its stock goes back.
  for (const old of db.orders.filter((x) => x.userId === req.user.id && x.paymentMethod === 'monime' && x.status === 'awaiting_payment' && x.paymentStatus === 'unpaid')) {
    if (db.payments.some((p) => p.orderId === old.id && ['completed', 'submitted'].includes(p.status))) continue;
    restoreStock(old); old.status = 'cancelled'; old.updatedAt = new Date().toISOString(); old.notes = ((old.notes || '') + ' [Replaced by a newer order]').trim(); closeOpenPayments(old);
  }
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Your cart is empty.' });
  if (!address || !address.fullName || !address.phone || !address.line1 || !address.city) {
    return res.status(400).json({ error: 'Please fill in your delivery details (name, phone, address, city).' });
  }

  const lineItems = [];
  const wanted = {};
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.productId && x.active);
    const qty = parseInt(it.qty, 10);
    if (!p || !(qty >= 1)) return res.status(400).json({ error: 'Invalid item in cart.' });
    wanted[p.id] = (wanted[p.id] || 0) + qty;
    if (p.stock < wanted[p.id]) return res.status(400).json({ error: `Only ${p.stock} left of “${p.name}”.` });
    const line = { productId: p.id, name: p.name, priceUSD: p.priceUSD, qty, image: p.image };
    if (p.unit) { line.unit = p.unit; line.unitQty = p.unitQty || 1; }
    if (Array.isArray(p.sizes) && p.sizes.length) {
      const size = String(it.size == null ? '' : it.size).trim().toUpperCase();
      if (!p.sizes.includes(size)) return res.status(400).json({ error: `Please choose a size for “${p.name}”.` });
      line.size = size;
    }
    lineItems.push(line);
  }

  let subtotalUSD = roundUSD(lineItems.reduce((s, i) => s + i.priceUSD * i.qty, 0));
  let discountUSD = 0;
  let couponObj = null;
  if (coupon) {
    couponObj = db.coupons.find((c) => c.code.toUpperCase() === String(coupon).toUpperCase() && c.active);
    if (!couponObj || couponClosed(couponObj.code)) return res.status(400).json({ error: 'Invalid coupon code.' });
    if (couponUsedBy(couponObj.code, req.user.id, deviceIdsOf(req), address.phone)) return res.status(400).json({ error: 'This coupon can be used only once per customer, and it has already been used by you, on this device or with this phone number.' });
    discountUSD = roundUSD((subtotalUSD * couponObj.percent) / 100);
  }
  const s = db.settings;
  const zoneName = String((address && address.zone) || '').trim();
  // Orders at or above the free-delivery amount ship free everywhere, so no delivery area is needed.
  const freeShip = s.freeShippingOverUSD > 0 && subtotalUSD - discountUSD >= s.freeShippingOverUSD;
  let zone = s.deliveryZones.find((z) => z.name === zoneName) || (s.deliveryZones.length === 1 ? s.deliveryZones[0] : null);
  if (!zone && freeShip) zone = { name: '', feeUSD: 0 };
  if (!zone) return res.status(400).json({ error: 'Please choose your delivery area.' });
  const shippingUSD = freeShip ? 0 : zone.feeUSD;
  const totalUSD = roundUSD(subtotalUSD - discountUSD + shippingUSD);

  // decrement stock
  for (const it of lineItems) {
    const p = db.products.find((x) => x.id === it.productId);
    p.stock -= it.qty;
  }

  const orderId = 'ZP-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const nowIso = new Date().toISOString();
  const order = {
    id: orderId, userId: req.user.id, items: lineItems,
    subtotalUSD, discountUSD, shippingUSD, totalUSD,
    currency: s.exchangeRate ? 'USD' : 'USD', exchangeRate: s.exchangeRate,
    address: { fullName: address.fullName, phone: address.phone, line1: address.line1, city: address.city, region: address.region || '', zone: zone.name },
    paymentMethod: method, paymentStatus: 'unpaid', status: 'awaiting_payment',
    coupon: couponObj ? couponObj.code : null, deviceIds: deviceIdsOf(req), notes: String(notes || '').slice(0, 500),
    createdAt: nowIso, updatedAt: nowIso
  };
  trackForStatus(order, 'awaiting_payment');
  db.orders.push(order);

  let payment = null;
  if (method === 'monime' || method === 'momo' || method === 'bank') {
    payment = {
      id: uid('PAY'), orderId, amountUSD: totalUSD, currency: 'USD', exchangeRate: s.exchangeRate, method,
      side: 'client', status: 'pending', reference: '',
      note: method === 'monime' ? 'Awaiting online payment' : method === 'momo' ? 'Awaiting mobile money transaction ID' : 'Awaiting transfer reference', createdAt: nowIso, updatedAt: nowIso
    };
    db.payments.push(payment);
  } // cod: no payment record until delivered / admin records it

  save();
  // Online-payment orders are only announced once the money has arrived (or the customer switches to another method).
  if (method === 'monime') { order.emailsPending = true; save(); } else sendOrderEmails(order);
  res.json({ order, payment });
});

// Customers cannot cancel once an order is placed. Only the store (admin) can cancel an order.
app.post('/api/orders/:id/cancel', auth, (req, res) => {
  res.status(403).json({ error: 'Orders cannot be cancelled once they are placed. Please contact the store if you need help.' });
});

// A customer who has not paid yet may switch the payment method of their order (e.g. bank -> mobile money).
app.post('/api/orders/:id/payment-method', auth, (req, res) => {
  const order = db.orders.find((x) => x.id === req.params.id);
  if (!order || order.userId !== req.user.id) return res.status(404).json({ error: 'Order not found.' });
  const method = ['monime', 'momo', 'bank', 'cod'].includes((req.body || {}).method) ? req.body.method : null;
  if (!method) return res.status(400).json({ error: 'Please choose a payment method.' });
  if (order.status !== 'awaiting_payment' || order.paymentStatus !== 'unpaid') return res.status(400).json({ error: 'The payment method can no longer be changed for this order.' });
  if (method === order.paymentMethod) return res.status(400).json({ error: 'This order already uses that payment method.' });
  if (!ENABLED_METHODS.includes(method) || !methodOn(method)) return res.status(400).json({ error: 'That payment method is not available right now.' });
  const mine = db.payments.filter((p) => p.orderId === order.id);
  if (mine.some((p) => p.status === 'submitted' || p.status === 'completed')) {
    return res.status(400).json({ error: 'You have already sent payment details for this order. Please wait while we verify them.' });
  }
  db.payments = db.payments.filter((p) => !(p.orderId === order.id && p.side === 'client' && ['pending', 'failed'].includes(p.status)));
  const nowIso = new Date().toISOString();
  let payment = null;
  if (method === 'monime' || method === 'momo' || method === 'bank') {
    payment = {
      id: uid('PAY'), orderId: order.id, amountUSD: order.totalUSD, currency: 'USD', exchangeRate: order.exchangeRate, method,
      side: 'client', status: 'pending', reference: '',
      note: method === 'monime' ? 'Awaiting online payment' : method === 'momo' ? 'Awaiting mobile money transaction ID' : 'Awaiting transfer reference', createdAt: nowIso, updatedAt: nowIso
    };
    db.payments.push(payment);
  }
  order.paymentMethod = method; order.updatedAt = nowIso;
  if (method !== 'monime' && order.emailsPending) sendOrderEmails(order);   // chose to pay another way: the order is now real
  save();
  res.json({ order, payment });
});

/* ---------------- Monime: hosted checkout for cards and mobile money ----------------
   The customer pays on Monime's own secure page, so card numbers and wallet PINs never touch ZUPA.
   An order is only marked paid after ZUPA asks Monime directly and the session is 'completed' (the webhook and the
   customer's return both just trigger that check). Keys live in Render environment variables only. */
const MONIME_BASE = String(process.env.MONIME_API_URL || 'https://api.monime.io').replace(/\/+$/, '');
async function monime(method, path, body, idem) {
  const headers = { Authorization: 'Bearer ' + String(process.env.MONIME_TOKEN).trim(), 'Monime-Space-Id': String(process.env.MONIME_SPACE_ID).trim(), 'Monime-Version': 'caph.2025-08-23', 'Content-Type': 'application/json' };
  if (idem) headers['Idempotency-Key'] = idem;
  let r;
  try { r = await fetch(MONIME_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) }); }
  catch (e) { console.error('[ZUPA] Monime unreachable:', e.message); throw new Error('The payment service could not be reached (' + String(e.message).slice(0, 80) + '). Please try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const why = (j.error && (j.error.message || j.error.reason || j.error.code)) || ('HTTP ' + r.status);
    console.error('[ZUPA] Monime request failed:', method, path, 'HTTP ' + r.status, JSON.stringify(j).slice(0, 600));
    throw new Error('The payment service could not complete that request (' + String(why).slice(0, 120) + '). Please try again.');
  }
  return j.result || j;
}
const siteBase = (req) => String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || ((req.headers['x-forwarded-proto'] || 'http') + '://' + req.headers.host)).replace(/\/+$/, '');
const leMinor = (o) => Math.round(o.totalUSD * o.exchangeRate * 100);   // Monime wants whole minor units (SLE 1.00 = 100)
const sessionIds = (p) => [p.sessionId, ...(p.sessionIds || [])].filter(Boolean);
function sendOrderEmails(o) {
  o.emailsPending = false;
  const cust = db.users.find((u) => u.id === o.userId);
  if (!cust) return;
  pushAdmins({ title: o.paymentStatus === 'paid' ? 'New paid order' : 'New order', body: `${o.id} from ${cust.name}: Le ${(o.totalUSD * o.exchangeRate).toLocaleString('en-US', { maximumFractionDigits: 0 })}`, link: '#/admin/orders', image: pushImageFor({ orderId: o.id }) });
  notify('new-order alert', alertTargets(), () => mailer.newOrderAlert(o, cust.name));
  if (cust.email && !/@zupa\.sl$/i.test(cust.email)) notify('order confirmation', cust.email, () => mailer.orderConfirmation(o, cust.name));
}
function monimePaid(o, pay, sess) {
  if (pay.status === 'completed') return;
  const nowIso = new Date().toISOString();
  pay.status = 'completed'; pay.reference = String(sess.orderNumber || sess.id || ''); pay.note = 'Paid online'; pay.verified = true; pay.updatedAt = nowIso;
  o.paymentStatus = 'paid'; if (o.status === 'awaiting_payment') o.status = 'paid'; o.updatedAt = nowIso;
  if (o.status === 'cancelled') { startRefund(o); }   // money arrived for an order we had already cancelled: it must go back
  if (o.emailsPending) sendOrderEmails(o); else pushAdmins({ title: 'Payment received', body: `Order ${o.id} was paid online.`, link: '#/admin/orders' });
  notifyUser(o.userId, { type: 'order', orderId: o.id, title: 'Payment received', body: `We received your payment for order ${o.id}. Thank you!`, link: '#/order/' + o.id });
  notify('payment received', alertTargets(), () => mailer.paymentReceivedAlert(o, pay));
}
// Ask Monime for the truth about this order's checkout sessions; marks the order paid only if one is completed.
async function settleMonime(o) {
  const pays = db.payments.filter((p) => p.orderId === o.id && p.side === 'client' && p.method === 'monime');
  for (const pay of pays) {
    if (pay.status === 'completed') return true;
    for (const id of sessionIds(pay).reverse()) {
      const sess = await monime('GET', '/v1/checkout-sessions/' + encodeURIComponent(id));
      if (sess.reference && sess.reference !== o.id) continue;   // never trust a session that belongs to another order
      if (sess.status === 'completed') { monimePaid(o, pay, sess); save(); return true; }
    }
  }
  return false;
}
app.post('/api/orders/:id/monime/start', auth, async (req, res) => {
  try {
    if (!monimeReady()) return res.status(400).json({ error: 'Online payment is not available right now.' });
    if (limited(req, 'mstart', 20, 10 * 60000)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const o = db.orders.find((x) => x.id === req.params.id);
    if (!o || o.userId !== req.user.id) return res.status(404).json({ error: 'Order not found.' });
    if (o.paymentMethod !== 'monime' || o.status !== 'awaiting_payment' || o.paymentStatus !== 'unpaid') return res.status(400).json({ error: 'This order is not waiting for an online payment.' });
    let pay = db.payments.find((p) => p.orderId === o.id && p.side === 'client' && p.method === 'monime' && p.status === 'pending');
    if (!pay) { pay = { id: uid('PAY'), orderId: o.id, amountUSD: o.totalUSD, currency: 'USD', exchangeRate: o.exchangeRate, method: 'monime', side: 'client', status: 'pending', reference: '', note: 'Awaiting online payment', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; db.payments.push(pay); }
    pay.attempts = (pay.attempts || 0) + 1;
    const site = siteBase(req);
    const fromApp = (req.body || {}).app ? '&app=1' : '';
    const names = o.items.map((i) => `${i.qty}x ${i.name}`).join(', ');
    const sess = await monime('POST', '/v1/checkout-sessions', {
      name: `ZUPA order ${o.id}`.slice(0, 150),
      description: names.slice(0, 1000),
      reference: o.id,
      successUrl: `${site}/pay/return?order=${encodeURIComponent(o.id)}&paid=1${fromApp}`,
      cancelUrl: `${site}/pay/return?order=${encodeURIComponent(o.id)}&cancelled=1${fromApp}`,
      lineItems: [{ type: 'custom', name: `ZUPA order ${o.id}`, description: names.slice(0, 100), price: { currency: 'SLE', value: leMinor(o) }, quantity: 1 }],
      brandingOptions: { primaryColor: '#E8590C' },
      metadata: { orderId: o.id, paymentId: pay.id }
    }, `${o.id}-${pay.id}-${pay.attempts}`.slice(0, 64));
    pay.sessionId = sess.id; pay.sessionIds = [...new Set([...(pay.sessionIds || []), sess.id])]; pay.redirectUrl = sess.redirectUrl; pay.updatedAt = new Date().toISOString();
    save();
    res.json({ url: sess.redirectUrl });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
// The customer came back from Monime: check straight away instead of waiting for the webhook.
app.post('/api/orders/:id/monime/check', auth, async (req, res) => {
  try {
    if (!monimeReady()) return res.json({ paid: false });
    if (limited(req, 'mcheck', 40, 10 * 60000)) return res.status(429).json({ error: 'Too many checks. Please wait a moment.' });
    const o = db.orders.find((x) => x.id === req.params.id);
    if (!o || o.userId !== req.user.id) return res.status(404).json({ error: 'Order not found.' });
    const paid = await settleMonime(o);
    res.json({ paid, status: o.status, paymentStatus: o.paymentStatus });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
app.post('/api/monime/webhook', (req, res) => {
  const secret = process.env.MONIME_WEBHOOK_SECRET; const raw = req.rawBody;
  const sig = String(req.headers['monime-signature'] || '');
  const t = (/(?:^|,)\s*t=(\d+)/.exec(sig) || [])[1];
  const v1 = [...sig.matchAll(/v1=([^,\s]+)/g)].map((m) => m[1]);
  const age = Date.now() / 1000 - Number(t);
  if (!secret || typeof raw !== 'string' || !t || !v1.length || age > 300 || age < -60) return res.status(401).json({ error: 'Invalid signature.' });
  const want = crypto.createHmac('sha256', secret).update(`${t}_${raw}`).digest('base64');
  if (!v1.some((v) => safeEq(v, want))) return res.status(401).json({ error: 'Invalid signature.' });
  res.status(200).json({ ok: true });   // answer fast; Monime waits only a few seconds
  // The payload is only used to find which order is meant; the real answer comes from asking Monime.
  const strings = []; (function walk(v, d) { if (d > 6 || v == null) return; if (typeof v === 'string') strings.push(v); else if (typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], d + 1); })(req.body, 0);
  const orders = new Set();
  for (const str of strings) {
    const byRef = db.orders.find((o) => o.id === str);
    if (byRef) orders.add(byRef);
    for (const p of db.payments) if (p.method === 'monime' && sessionIds(p).includes(str)) { const o = db.orders.find((x) => x.id === p.orderId); if (o) orders.add(o); }
  }
  (async () => { for (const o of orders) { try { await settleMonime(o); } catch (e) { console.error('[ZUPA] Monime webhook check failed:', e.message); } } })();
});

/* ---------------- Customer payments: bank transfer and mobile money ----------------
   The customer sends the money to the store's own account / wallet (details are set by the owner in
   Admin -> Settings) and submits the transaction ID. An admin checks it against the bank or wallet
   statement and only then marks the payment as paid. Nothing the browser says can mark an order paid. */
app.post('/api/payments/:id/submit-reference', auth, (req, res) => {
  const pay = db.payments.find((p) => p.id === req.params.id);
  if (!pay) return res.status(404).json({ error: 'Payment not found.' });
  const order = db.orders.find((o) => o.id === pay.orderId);
  if (!order || order.userId !== req.user.id) return res.status(403).json({ error: 'Not your payment.' });
  if (pay.side !== 'client' || !['bank', 'momo'].includes(pay.method)) return res.status(400).json({ error: 'This payment does not use a reference.' });
  if (!['pending', 'submitted', 'failed'].includes(pay.status) || order.status !== 'awaiting_payment') {
    return res.status(400).json({ error: 'This payment can no longer be changed.' });
  }
  const { reference, provider, senderPhone } = req.body || {};
  const ref = String(reference || '').trim().slice(0, 60);
  if (ref.length < 4) return res.status(400).json({ error: 'Please enter your transfer reference / transaction ID.' });
  let note = 'Client submitted reference — awaiting admin verification';
  if (pay.method === 'momo') {
    if (!momoReady().some((m) => m.provider === provider)) return res.status(400).json({ error: 'Please choose the mobile money provider you paid with.' });
    const phone = String(senderPhone || '').trim();
    if (!/^\+?[0-9 ]{8,15}$/.test(phone)) return res.status(400).json({ error: 'Enter the phone number you sent the money from.' });
    note = `${provider} • from ${phone} — awaiting admin verification`;
  }
  // one transaction ID can only pay for one order
  const used = db.payments.some((x) => x.id !== pay.id && x.method === pay.method && x.reference && x.reference.toLowerCase() === ref.toLowerCase() && ['submitted', 'completed'].includes(x.status));
  if (used) return res.status(400).json({ error: 'That reference has already been used for another payment. Please check it, or contact the store.' });
  pay.status = 'submitted';
  pay.reference = ref;
  if (pay.method === 'momo') { pay.provider = provider; pay.senderPhone = String(senderPhone).trim(); }   // kept so a refund goes back to the same wallet
  pay.note = note;
  pay.updatedAt = new Date().toISOString();
  if (order.paymentStatus === 'failed') order.paymentStatus = 'unpaid';
  save();
  notify('payment alert', alertTargets(), () => mailer.paymentSubmittedAlert(order, pay));
  pushAdmins({ title: 'Payment to verify', body: `Order ${order.id}: a customer sent payment details.`, link: '#/admin/payments' });
  res.json({ ok: true, payment: pay, order });
});

/* ---------------- Coupons (public check) ---------------- */
app.get('/api/coupons/validate', (req, res) => {
  if (limited(req, 'coupon', 30, 10 * 60000)) return res.status(429).json({ error: 'Too many coupon attempts. Please wait a few minutes.' });
  const code = String(req.query.code || '').toUpperCase().slice(0, 40);
  const c = db.coupons.find((x) => x.code === code && x.active);
  if (!c || couponClosed(c.code)) return res.status(404).json({ error: 'Invalid coupon code.' });
  const me = currentUser(req);
  if (couponUsedBy(c.code, me && me.id, deviceIdsOf(req), '')) return res.status(400).json({ error: 'You have already used this coupon. It can be used once per customer.' });
  res.json({ code: c.code, percent: c.percent });
});

/* ---------------- ADMIN ---------------- */
app.use('/api/admin', auth, adminOnly);

app.get('/api/admin/stats', (req, res) => {
  const completed = db.payments.filter((p) => p.status === 'completed');
  const revenueUSD = roundUSD(completed.reduce((s, p) => s + p.amountUSD, 0));
  const paidOrders = db.orders.filter((o) => ['paid', 'processing', 'shipped', 'delivered'].includes(o.status));
  const customers = db.users.filter((u) => u.role === 'customer' && !u.deletedAt);
  const lowStock = db.products.filter((p) => p.stock <= 5).map((p) => ({ id: p.id, name: p.name, stock: p.stock }));
  // last 7 days revenue (completed payments by day)
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-GB', { weekday: 'short' });
    const total = round2(
      completed.filter((p) => String(p.updatedAt || p.createdAt).slice(0, 10) === key).reduce((s, p) => s + p.amountUSD, 0)
    );
    days.push({ key, label, total });
  }
  const recent = [...db.orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 8);
  const pendingPayments = db.payments.filter((p) => ['pending', 'submitted'].includes(p.status)).length;
  res.json({
    revenueUSD, revenueSLE: round2(completed.reduce((t, p) => t + p.amountUSD * (p.exchangeRate || db.settings.exchangeRate), 0)),
    orders: db.orders.length, paidOrders: paidOrders.length, customers: customers.length,
    products: db.products.length, lowStock, days, recent, pendingPayments,
    openOrders: db.orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length
  });
});

/* image upload (drag & drop / file picker) */
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
const IMG_TYPES = {
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  'image/webp': { ext: 'webp', magic: [0x52, 0x49, 0x46, 0x46] },
  'image/gif': { ext: 'gif', magic: [0x47, 0x49, 0x46] }
};
app.post('/api/admin/upload', (req, res) => {
  const m = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)$/.exec(String((req.body || {}).dataUrl || ''));
  const type = m && IMG_TYPES[m[1]];
  if (!type) return res.status(400).json({ error: 'Please choose a PNG, JPG, WEBP or GIF image.' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) return res.status(400).json({ error: 'Image is too large (maximum 5 MB).' });
  if (!type.magic.every((b, i) => buf[i] === b)) return res.status(400).json({ error: 'That file is not a valid image.' });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const name = crypto.randomBytes(8).toString('hex') + '.' + type.ext; // random name: the client cannot choose a path
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  const done = () => { logAudit(req, 'image.upload', name); save(); res.json({ path: 'uploads/' + name }); };
  if (storage) storage.putUpload(name, m[1], buf).then(done).catch((e) => { console.error('[ZUPA] upload not saved to Neon:', e.message); res.status(500).json({ error: 'Could not store the image. Please try again.' }); });
  else done();
});
// Images uploaded earlier (or on another machine) are restored from Neon when missing on disk
app.get('/uploads/:name', async (req, res, next) => {
  if (!storage || !/^[0-9a-f]{16}\.(png|jpg|webp|gif)$/.test(req.params.name)) return next();
  try {
    const u = await storage.getUpload(req.params.name);
    if (!u) return next();
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, req.params.name), u.data);
    res.setHeader('Content-Type', u.mime); res.setHeader('Cache-Control', 'public, max-age=86400'); res.end(u.data);
  } catch (e) { next(); }
});

/* best sellers (paid / fulfilled orders only) */
function bestSellers(days) {
  const since = days > 0 ? Date.now() - days * 86400000 : 0;
  const map = new Map();
  for (const o of db.orders) {
    if (!['paid', 'processing', 'shipped', 'delivered'].includes(o.status)) continue;
    if (new Date(o.createdAt).getTime() < since) continue;
    for (const it of o.items) {
      const r = map.get(it.productId) || { productId: it.productId, name: it.name, image: it.image, units: 0, revenueUSD: 0, orders: 0, lastSoldAt: o.createdAt };
      r.units += it.qty; r.revenueUSD = roundUSD(r.revenueUSD + it.qty * it.priceUSD); r.orders += 1;
      if (new Date(o.createdAt) > new Date(r.lastSoldAt)) r.lastSoldAt = o.createdAt;
      map.set(it.productId, r);
    }
  }
  return [...map.values()].sort((a, b) => b.units - a.units || b.revenueUSD - a.revenueUSD).slice(0, 5);
}
app.get('/api/admin/best-sellers', (req, res) => {
  const days = Math.max(0, parseInt(req.query.days, 10) || 0);
  res.json({ days, generatedAt: new Date().toISOString(), items: bestSellers(days) });
});

/* admin accounts: each admin signs in with their own credentials; only the owner manages them */
function ownerOnly(req, res, next) {
  if (req.user.adminRole !== 'owner') return res.status(403).json({ error: 'Only the store owner can manage admin accounts.' });
  next();
}
const adminView = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, adminRole: u.adminRole, active: u.active !== false, createdAt: u.createdAt, products: db.products.filter((p) => p.createdById === u.id).length });
app.get('/api/admin/admins', (req, res) => res.json(db.users.filter((u) => u.role === 'admin').map(adminView)));
app.post('/api/admin/admins', ownerOnly, (req, res) => {
  const { name, email, password, phone } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and a temporary password are required.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase())) return res.status(400).json({ error: 'An account with that email already exists.' });
  const salt = crypto.randomBytes(16).toString('hex');
  const u = { id: uid('u'), name: String(name).slice(0, 80), email: String(email).toLowerCase(), phone: phone || '', city: '', role: 'admin', adminRole: 'admin', active: true, salt, passwordHash: hashPw(String(password), salt), createdAt: new Date().toISOString() };
  db.users.push(u);
  logAudit(req, 'admin.create', u.email);
  save();
  res.json(adminView(u));
});
app.put('/api/admin/admins/:id', ownerOnly, (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id && x.role === 'admin');
  if (!u) return res.status(404).json({ error: 'Admin not found.' });
  if (u.adminRole === 'owner') return res.status(400).json({ error: 'The owner account cannot be changed here.' });
  const { active, password } = req.body || {};
  if (active != null) {
    u.active = !!active;
    if (!u.active) revokeUserTokens(u.id); // sign them out everywhere
    logAudit(req, u.active ? 'admin.activate' : 'admin.deactivate', u.email);
  }
  if (password != null) {
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    u.salt = crypto.randomBytes(16).toString('hex'); u.passwordHash = hashPw(String(password), u.salt);
    revokeUserTokens(u.id);
    logAudit(req, 'admin.reset-password', u.email);
  }
  save();
  res.json(adminView(u));
});
app.get('/api/admin/audit', ownerOnly, (req, res) => res.json([...db.audit].reverse().slice(0, 100)));

// Prices are entered in Le and stay fixed in Le; the USD figure follows today's exchange rate.
function setPrice(p, b) {
  if (b.priceSLE != null && b.priceSLE !== '') p.priceSLE = round2(Math.max(0, parseFloat(b.priceSLE) || 0));
  else if (b.priceUSD != null) p.priceSLE = round2(Math.max(0, parseFloat(b.priceUSD) || 0) * db.settings.exchangeRate);
  p.priceUSD = roundUSD(p.priceSLE / db.settings.exchangeRate);
}

/* ---------------- Notifications (in-app) ----------------
   - 'delivered': sent the moment an order is marked delivered, with a Received button. If the customer has not
     confirmed after 24 hours, an email follows (see sweepReceiveReminders).
   - 'deal': sent when a product's price drops, to customers who bought it or looked at it in the last 30 days. */
if (!Array.isArray(db.notifications)) db.notifications = [];
/* ---------------- Push notifications (phone banners, even when the app is closed) ----------------
   The app gives the server an Expo push token for each phone; the server hands messages to Expo's free push service,
   which delivers them through Google (Android). Every in-app notification is also sent as a push. */
if (!Array.isArray(db.pushTokens)) db.pushTokens = [];
if (!Array.isArray(db.pushLog)) db.pushLog = [];
const pubUrl = () => String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://zupa-dk45.onrender.com').replace(/\/+$/, '');
const absImg = (img) => (!img ? '' : /^https?:\/\//i.test(img) ? img : pubUrl() + '/' + String(img).replace(/^\/+/, ''));
async function expoPush(messages) {
  if (!messages.length) return;
  const dead = new Set();
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const r = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(chunk), signal: AbortSignal.timeout(15000) });
      const j = await r.json().catch(() => ({}));
      (j.data || []).forEach((t, k) => { if (t && t.status === 'error') { console.error('[ZUPA] push error:', t.message || t.details); if (t.details && t.details.error === 'DeviceNotRegistered') dead.add(chunk[k].to); } });
    } catch (e) { console.error('[ZUPA] push could not be sent:', e.message); }
  }
  if (dead.size) { db.pushTokens = db.pushTokens.filter((t) => !dead.has(t.token)); save(); }
}
function pushToUsers(userIds, m) {
  const ids = new Set(userIds);
  const msgs = db.pushTokens.filter((t) => ids.has(t.userId)).map((t) => ({
    to: t.token, title: String(m.title || 'ZUPA').slice(0, 80), body: String(m.body || '').slice(0, 220), sound: 'default', channelId: 'default', priority: 'high',
    data: { link: m.link || '' }, ...(m.image ? { richContent: { image: absImg(m.image) } } : {})
  }));
  expoPush(msgs).catch(() => {});
  return msgs.length;
}
const pushAdmins = (m) => pushToUsers(db.users.filter((u) => u.role === 'admin' && u.active !== false && !u.deletedAt).map((u) => u.id), m);
function pushImageFor(n) {
  if (n.image) return n.image;
  if (n.productId) { const p = db.products.find((x) => x.id === n.productId); if (p && p.image) return p.image; }
  if (n.orderId) { const o = db.orders.find((x) => x.id === n.orderId); const it = o && (o.items || [])[0]; if (it && it.image) return it.image; }
  return '';
}
app.post('/api/push/register', auth, (req, res) => {
  const token = String((req.body || {}).token || '');
  if (!/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/.test(token)) return res.status(400).json({ error: 'Invalid push token.' });
  const now = new Date().toISOString();
  const row = db.pushTokens.find((t) => t.token === token);
  if (row) { row.userId = req.user.id; row.lastSeen = now; } else db.pushTokens.push({ token, userId: req.user.id, platform: 'android', createdAt: now, lastSeen: now });
  // a phone belongs to one signed-in person at a time; keep the list small
  const mine = db.pushTokens.filter((t) => t.userId === req.user.id);
  if (mine.length > 5) { const drop = new Set(mine.sort((a, b) => a.lastSeen.localeCompare(b.lastSeen)).slice(0, mine.length - 5).map((t) => t.token)); db.pushTokens = db.pushTokens.filter((t) => !drop.has(t.token)); }
  save();
  res.json({ ok: true });
});
app.post('/api/push/unregister', auth, (req, res) => {
  const token = String((req.body || {}).token || '');
  db.pushTokens = db.pushTokens.filter((t) => !(t.token === token && t.userId === req.user.id));
  save();
  res.json({ ok: true });
});
function notifyUser(userId, n) {
  pushToUsers([userId], { title: n.title, body: n.body, link: n.link, image: pushImageFor(n) });
  db.notifications.push({ id: uid('N'), userId, readAt: null, createdAt: new Date().toISOString(), ...n });
  const mine = db.notifications.filter((x) => x.userId === userId);
  if (mine.length > 60) { const drop = new Set(mine.slice(0, mine.length - 60).map((x) => x.id)); db.notifications = db.notifications.filter((x) => !drop.has(x.id)); }
}
// a price cut keeps the old price so shoppers see it crossed out; a rise or a return to the old price clears it
function trackPriceChange(p, oldPrice) {
  const was = p.wasPriceSLE > oldPrice ? p.wasPriceSLE : oldPrice;
  p.wasPriceSLE = was;
  return (was - p.priceSLE) / was >= 0.05;   // only real discounts (5% or more) are announced
}
function notifyDeal(p) {
  const since = Date.now() - 30 * 86400000;
  const bought = new Set(db.orders.filter((o) => o.status !== 'cancelled' && (o.items || []).some((i) => i.productId === p.id)).map((o) => o.userId));
  const pct = Math.round(((p.wasPriceSLE - p.priceSLE) / p.wasPriceSLE) * 100);
  const fmt = (n) => 'Le ' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  for (const u of db.users) {
    if (u.role === 'admin' || u.active === false || u.deletedAt || u.notifyDeals === false) continue;
    const viewed = (u.viewed || []).some((v) => v.id === p.id && new Date(v.at).getTime() >= since);
    if (!bought.has(u.id) && !viewed) continue;
    if (db.notifications.some((n) => n.userId === u.id && n.type === 'deal' && n.productId === p.id && Date.now() - new Date(n.createdAt).getTime() < 6 * 3600000)) continue;
    notifyUser(u.id, { type: 'deal', productId: p.id, title: `${pct}% off: ${p.name}`, body: `Now ${fmt(p.priceSLE)} (was ${fmt(p.wasPriceSLE)}). ${bought.has(u.id) ? 'You bought this before.' : 'You looked at this recently.'}`, link: '#/product/' + p.id });
  }
}
app.get('/api/notifications', auth, (req, res) => {
  const mine = db.notifications.filter((n) => n.userId === req.user.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 40);
  res.json({ unread: mine.filter((n) => !n.readAt).length, items: mine });
});
app.post('/api/notifications/read', auth, (req, res) => {
  const { id } = req.body || {};
  const now = new Date().toISOString();
  db.notifications.forEach((n) => { if (n.userId === req.user.id && !n.readAt && (!id || n.id === id)) n.readAt = now; });
  save();
  res.json({ ok: true });
});
// The customer confirms the package arrived (the "Received" button).
app.post('/api/orders/:id/received', auth, (req, res) => {
  const o = orderByIdFor(req, req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  if (o.status !== 'delivered') return res.status(400).json({ error: 'You can confirm once the order is marked as delivered.' });
  if (!o.receivedAt) {
    o.receivedAt = new Date().toISOString();
    db.notifications.forEach((n) => { if (n.userId === o.userId && n.orderId === o.id && !n.readAt) n.readAt = o.receivedAt; });
    save();
  }
  res.json({ ...o, payments: db.payments.filter((p) => p.orderId === o.id) });
});
// Email the reminder to customers who have not confirmed after 24 hours. Runs every 10 minutes (and once after start-up).
function sweepReceiveReminders() {
  const cutoff = Date.now() - 24 * 3600000;
  let changed = false;
  for (const o of db.orders) {
    if (o.status !== 'delivered' || o.receivedAt || !o.deliveredAt || new Date(o.deliveredAt).getTime() > cutoff) continue;
    o.emailed = o.emailed || {};
    if (o.emailed.receiveReminder) continue;
    o.emailed.receiveReminder = new Date().toISOString(); changed = true;
    const cust = db.users.find((u) => u.id === o.userId);
    if (cust && cust.email && !/@zupa\.sl$/i.test(cust.email)) notify('receive reminder', cust.email, () => mailer.receiveReminderEmail(o, cust.name));
  }
  if (changed) save();
}
setInterval(sweepReceiveReminders, 10 * 60 * 1000).unref();
setTimeout(sweepReceiveReminders, 30 * 1000).unref();

/* products CRUD */
app.get('/api/admin/products', (req, res) => res.json(db.products));
app.post('/api/admin/products', (req, res) => {
  const b = req.body || {};
  if (!b.name || (b.priceUSD == null && b.priceSLE == null)) return res.status(400).json({ error: 'Name and price are required.' });
  const p = {
    id: String(b.id || b.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || uid('p'),
    name: String(b.name).slice(0, 120),
    category: b.category || db.settings.categories[0],
    priceUSD: 0, priceSLE: 0,
    stock: Math.max(0, parseInt(b.stock, 10) || 0),
    active: b.active !== false,
    featured: !!b.featured,
    image: b.image || 'images/coffee.png',
    description: String(b.description || '').slice(0, 2000),
    sizes: b.sizes != null ? cleanSizes(b.sizes) : suggestSizes({ name: b.name }),
    gallery: cleanGallery(b.gallery),
    ...cleanUnit(b.unit, b.unitQty),
    reviews: [], createdAt: new Date().toISOString(),
    createdById: req.user.id, createdByName: req.user.name   // set by the server, never trusted from the browser
  };
  if (db.products.find((x) => x.id === p.id)) p.id = uid('p');
  setPrice(p, b);
  db.products.push(p);
  logAudit(req, 'product.create', p.id);
  save();
  res.json(p);
});
/* bulk import: rows come from a spreadsheet saved as CSV (the browser parses it; the server checks every row again) */
const toBool = (v, dflt) => { const t = String(v == null ? '' : v).trim().toLowerCase(); if (!t) return dflt; if (['yes', 'y', 'true', '1', 'x'].includes(t)) return true; if (['no', 'n', 'false', '0'].includes(t)) return false; return null; };
function checkImportRow(r, catMap) {
  const name = clean(r.name, 120);
  if (!name) return { error: 'Name is missing.' };
  const category = catMap.get(String(r.category || '').trim().toLowerCase());
  if (!category) return { error: r.category ? `Unknown category “${clean(r.category, 40)}”.` : 'Category is missing.' };
  const priceTxt = String(r.priceSLE == null ? '' : r.priceSLE).replace(/nle|le|,|\s/gi, '');
  const price = parseFloat(priceTxt);
  if (!/^\d+(\.\d+)?$/.test(priceTxt) || !(price > 0) || price > 1e9) return { error: 'Price (Le) must be a number above 0.' };
  const stockTxt = String(r.stock == null ? '' : r.stock).trim();
  if (stockTxt && !/^\d{1,7}$/.test(stockTxt)) return { error: 'Stock must be a whole number.' };
  const image = String(r.image || '').trim();
  if (image && !/^(https:\/\/[^\s"'<>]{4,480}|(images|uploads)\/[A-Za-z0-9._-]{1,80})$/.test(image)) return { error: 'Image must be an https:// link (or leave it empty and add the photo later).' };
  const featured = toBool(r.featured, false), active = toBool(r.active, true);
  if (featured === null || active === null) return { error: 'Featured / Active must be yes or no.' };
  const sz = String(r.sizes == null ? '' : r.sizes).trim();
  const sizes = !sz ? suggestSizes({ name }) : /^(none|no|-|n\/a)$/i.test(sz) ? [] : cleanSizes(sz);
  return { value: { name, sizes, category, price: round2(price), stock: stockTxt ? parseInt(stockTxt, 10) : 0, image: image || 'images/placeholder.png', description: clean(r.description, 2000), featured, active } };
}
app.post('/api/admin/products/bulk', (req, res) => {
  const rows = (req.body || {}).rows;
  if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'The file has no product rows.' });
  if (rows.length > 500) return res.status(400).json({ error: 'Please import at most 500 products at a time.' });
  const catMap = new Map(db.settings.categories.map((c) => [c.toLowerCase(), c]));
  const names = new Set(db.products.map((p) => p.name.trim().toLowerCase()));
  const created = [], skipped = [];
  rows.forEach((r, i) => {
    const line = parseInt(r && r.line, 10) || i + 2;
    const chk = checkImportRow(r || {}, catMap);
    if (chk.error) return skipped.push({ line, name: clean(r && r.name, 60), reason: chk.error });
    const v = chk.value, key = v.name.toLowerCase();
    if (names.has(key)) return skipped.push({ line, name: v.name, reason: 'A product with this name already exists.' });
    names.add(key);
    let id = v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || uid('p');
    if (db.products.find((x) => x.id === id)) id = uid('p');
    const p = {
      id, name: v.name, category: v.category, priceUSD: 0, priceSLE: 0, stock: v.stock, active: v.active, featured: v.featured,
      image: v.image, description: v.description, sizes: v.sizes, gallery: [], unit: '', unitQty: 1, reviews: [], createdAt: new Date().toISOString(),
      createdById: req.user.id, createdByName: req.user.name
    };
    setPrice(p, { priceSLE: v.price });
    db.products.push(p);
    created.push(p.id);
  });
  if (created.length) { logAudit(req, 'product.bulk-import', `${created.length} products`); save(); }
  res.json({ created: created.length, skipped });
});
app.put('/api/admin/products/:id', (req, res) => {
  const p = db.products.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const b = req.body || {};
  if (b.name != null) p.name = String(b.name).slice(0, 120);
  if (b.category != null) p.category = b.category;
  const oldPrice = p.priceSLE;
  if (b.priceUSD != null || b.priceSLE != null) setPrice(p, b);
  const dropped = p.priceSLE < oldPrice ? trackPriceChange(p, oldPrice) : (p.priceSLE > oldPrice ? (delete p.wasPriceSLE, delete p.wasPriceUSD, false) : false);
  if (b.stock != null) p.stock = Math.max(0, parseInt(b.stock, 10) || 0);
  if (b.active != null) p.active = !!b.active;
  if (b.featured != null) p.featured = !!b.featured;
  if (b.image != null) p.image = b.image;
  if (b.description != null) p.description = String(b.description).slice(0, 2000);
  if (b.sizes != null) p.sizes = cleanSizes(b.sizes);
  if (b.gallery != null) p.gallery = cleanGallery(b.gallery);
  if (b.unit != null) Object.assign(p, cleanUnit(b.unit, b.unitQty));
  p.updatedById = req.user.id; p.updatedByName = req.user.name; p.updatedAt = new Date().toISOString();
  logAudit(req, 'product.update', p.id);
  applyRate();
  if (dropped) notifyDeal(p);
  save();
  res.json(p);
});
app.delete('/api/admin/products/:id', (req, res) => {
  const idx = db.products.findIndex((x) => x.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Product not found.' });
  const p = db.products[idx];
  if (db.orders.some((o) => o.items.some((i) => i.productId === p.id))) {
    p.active = false; // soft delete — appears in old orders
    logAudit(req, 'product.hide', p.id);
    save();
    return res.json({ ok: true, softDeleted: true });
  }
  db.products.splice(idx, 1);
  logAudit(req, 'product.delete', p.id);
  save();
  res.json({ ok: true });
});

/* orders admin */
app.get('/api/admin/orders', (req, res) => {
  const list = [...db.orders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map((o) => {
      const u = db.users.find((x) => x.id === o.userId);
      return { ...o, customerName: u ? u.name : 'Unknown', customerEmail: u ? u.email : '', payments: db.payments.filter((p) => p.orderId === o.id) };
    });
  res.json(list);
});
/* Refunds: when the store cancels an order the customer has paid for (or says they paid), the money goes back the way it came,
   within 3 working days (Mon-Fri). The admin marks it as sent once the transfer is done. */
function addWorkingDays(from, n) {
  const d = new Date(from);
  while (n > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) n--; }
  return d;
}
function startRefund(o) {
  if (o.refund || !['momo', 'bank', 'monime'].includes(o.paymentMethod)) return;
  const mine = db.payments.filter((p) => p.orderId === o.id && p.side === 'client');
  const paid = mine.find((p) => p.status === 'completed') || (o.paymentStatus === 'paid' ? mine[0] : null);
  const claimed = mine.find((p) => p.status === 'submitted');
  const pay = paid || claimed;
  if (!pay) return;
  const to = o.paymentMethod === 'momo'
    ? `${pay.provider || 'mobile money'}${pay.senderPhone ? ' ' + pay.senderPhone : ' number you paid from'}`
    : o.paymentMethod === 'monime' ? 'the card or mobile money account you paid with' : 'the bank account you paid from';
  o.refund = {
    status: 'pending', method: o.paymentMethod, to, reference: pay.reference || '', verified: !!paid,
    amountUSD: o.totalUSD, exchangeRate: o.exchangeRate, createdAt: new Date().toISOString(),
    due: addWorkingDays(Date.now(), 3).toISOString()
  };
}
// A cancelled order has nothing left to verify: close its open payments (the refund record keeps the customer's reference).
function closeOpenPayments(o) {
  for (const p of db.payments) {
    if (p.orderId === o.id && ['pending', 'submitted'].includes(p.status)) {
      p.status = 'cancelled'; p.note = 'Order cancelled' + (o.refund ? ' — refund ' + (o.refund.status === 'sent' ? 'sent' : 'due') : ''); p.updatedAt = new Date().toISOString();
    }
  }
}
// Tell the customer once per status: processing, shipped (with the delivery estimate), delivered, cancelled.
function emailStatus(o, status) {
  if (!['processing', 'shipped', 'delivered', 'cancelled', 'refunded'].includes(status)) return;
  o.emailed = o.emailed || {};
  const cust = db.users.find((u) => u.id === o.userId);
  if (o.emailed[status] || !cust || !cust.email || /@zupa\.sl$/i.test(cust.email)) return;
  o.emailed[status] = new Date().toISOString();
  notify('order ' + status, cust.email, () => mailer.orderStatusEmail(o, cust.name, status));
}
app.put('/api/admin/orders/:id', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const { status } = req.body || {};
  const flow = { awaiting_payment: 1, paid: 2, processing: 3, shipped: 4, delivered: 5 };
  const nowIso = new Date().toISOString();
  if (status === 'cancelled') {
    if (o.status === 'delivered') return res.status(400).json({ error: 'Delivered orders cannot be cancelled.' });
    for (const it of o.items) {
      const p = db.products.find((x) => x.id === it.productId);
      if (p) p.stock += it.qty;
    }
    const wasCancelled = o.status === 'cancelled';
    o.status = 'cancelled';
    trackForStatus(o, 'cancelled');
    o.updatedAt = nowIso;
    if (!wasCancelled) { startRefund(o); closeOpenPayments(o); emailStatus(o, 'cancelled'); if (o.refund) logAudit(req, 'refund.due', o.id + ' ' + o.refund.to); }
    save();
    return res.json(o);
  }
  if (!flow[status]) return res.status(400).json({ error: 'Invalid status.' });
  // advancing one step at a time (or back within flow), but not into paid unless payment done
  if (status === 'paid' && o.paymentStatus !== 'paid') {
    return res.status(400).json({ error: 'Record/complete a payment first.' });
  }
  if (status === 'processing' && !['paid', 'awaiting_payment'].includes(o.status) && o.paymentStatus !== 'paid') {
    return res.status(400).json({ error: 'Order must be paid first.' });
  }
  const changed = o.status !== status;
  if (changed) { trackForStatus(o, status); logAudit(req, 'order.' + status, o.id); }
  if (status === 'shipped') setEta(o, (req.body || {}).eta, req.user.name);
  o.status = status;
  o.updatedAt = nowIso;
  if (changed) {
    if (status === 'delivered') {
      // app notification first; the email only follows after 24 hours if they have not pressed Received
      o.deliveredAt = nowIso;
      notifyUser(o.userId, { type: 'delivered', orderId: o.id, title: 'Your order has arrived', body: `Order ${o.id} was marked as delivered. Please tap Received to confirm you have it.`, link: '#/order/' + o.id });
    } else emailStatus(o, status);
  }
  save();
  res.json(o);
});
/* Edit an order: take one item (or some units of it) off, e.g. because it went out of stock before the order was packed.
   Totals are recalculated; if the customer already paid, a refund for just that item is created (same 3-working-day rule). */
app.post('/api/admin/orders/:id/items/remove', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  if (!['awaiting_payment', 'paid', 'processing'].includes(o.status)) return res.status(400).json({ error: 'Items can only be changed before the order is shipped.' });
  const body = req.body || {};
  const idx = parseInt(body.index, 10);
  const it = o.items[idx];
  if (!it) return res.status(400).json({ error: 'That item is not in this order.' });
  const qty = parseInt(body.qty, 10);
  if (!(qty >= 1 && qty <= it.qty)) return res.status(400).json({ error: 'Choose how many units to remove (1 to ' + it.qty + ').' });
  const remaining = o.items.reduce((s, i) => s + i.qty, 0) - qty;
  if (remaining < 1) return res.status(400).json({ error: 'That is everything in this order. Cancel the order instead.' });
  const reason = String(body.reason || 'Out of stock').trim().slice(0, 80);
  const oldTotal = o.totalUSD;
  const ratio = o.subtotalUSD > 0 ? o.discountUSD / o.subtotalUSD : 0;
  const removed = { productId: it.productId, name: it.name, size: it.size || '', priceUSD: it.priceUSD, qty };
  if (body.restock) { const p = db.products.find((x) => x.id === it.productId); if (p) p.stock = (p.stock || 0) + qty; }
  it.qty -= qty;
  if (it.qty === 0) o.items.splice(idx, 1);
  o.subtotalUSD = roundUSD(o.items.reduce((s, i) => s + i.priceUSD * i.qty, 0));
  o.discountUSD = roundUSD(o.subtotalUSD * ratio);
  o.totalUSD = roundUSD(o.subtotalUSD - o.discountUSD + o.shippingUSD);   // delivery stays as the customer was quoted
  const owed = roundUSD(oldTotal - o.totalUSD);
  const nowIso = new Date().toISOString();
  const rec = { id: uid('IR'), ...removed, reason, amountUSD: owed, exchangeRate: o.exchangeRate, createdAt: nowIso, by: req.user.name, status: 'none' };
  const mine = db.payments.filter((p) => p.orderId === o.id && p.side === 'client');
  const paid = mine.find((p) => p.status === 'completed') || (o.paymentStatus === 'paid' ? mine[0] : null);
  const claimed = mine.find((p) => p.status === 'submitted');
  const pay = paid || claimed;
  if (pay && ['momo', 'bank', 'monime'].includes(o.paymentMethod) && owed > 0) {
    rec.status = 'pending'; rec.verified = !!paid; rec.reference = pay.reference || '';
    rec.to = o.paymentMethod === 'momo' ? `${pay.provider || 'mobile money'}${pay.senderPhone ? ' ' + pay.senderPhone : ' number you paid from'}` : o.paymentMethod === 'monime' ? 'the card or mobile money account you paid with' : 'the bank account you paid from';
    rec.due = addWorkingDays(Date.now(), 3).toISOString();
  } else {
    for (const p of mine) if (p.status === 'pending') { p.amountUSD = o.totalUSD; p.updatedAt = nowIso; }   // nothing paid yet: the bill just gets smaller
  }
  o.itemRefunds = o.itemRefunds || []; o.itemRefunds.push(rec);
  o.updatedAt = nowIso;
  logAudit(req, 'order.item-removed', `${o.id} ${it.name} x${qty} (${reason})`);
  notifyUser(o.userId, { type: 'order', orderId: o.id, title: 'An item was removed from your order', body: `${qty > 1 ? qty + ' × ' : ''}${removed.name} (${reason.toLowerCase()}).${rec.status === 'pending' ? ' A refund is on its way.' : ''}`, link: '#/order/' + o.id });
  const cust = db.users.find((u) => u.id === o.userId);
  if (cust && cust.email && !/@zupa\.sl$/i.test(cust.email)) notify('order item removed', cust.email, () => mailer.itemChangeEmail(o, cust.name, rec, 'removed'));
  save();
  res.json(o);
});
app.post('/api/admin/orders/:id/item-refunds/:rid/sent', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  const r = o && (o.itemRefunds || []).find((x) => x.id === req.params.rid);
  if (!r || r.status !== 'pending') return res.status(404).json({ error: 'No pending refund found.' });
  const ref = String((req.body || {}).reference || '').trim().slice(0, 60);
  if (ref.length < 3) return res.status(400).json({ error: 'Enter the transaction ID of the refund you sent.' });
  r.status = 'sent'; r.sentAt = new Date().toISOString(); r.sentBy = req.user.name; r.sentRef = ref; o.updatedAt = r.sentAt;
  logAudit(req, 'refund.sent', o.id + ' item ' + r.name + ' ref ' + ref);
  const cust = db.users.find((u) => u.id === o.userId);
  if (cust && cust.email && !/@zupa\.sl$/i.test(cust.email)) notify('item refund sent', cust.email, () => mailer.itemChangeEmail(o, cust.name, r, 'sent'));
  save();
  res.json(o);
});
app.post('/api/admin/orders/:id/refund', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o || !o.refund) return res.status(404).json({ error: 'This order has no refund to send.' });
  if (o.refund.status === 'sent') return res.status(400).json({ error: 'This refund was already marked as sent.' });
  const ref = String((req.body || {}).reference || '').trim().slice(0, 60);
  if (ref.length < 3) return res.status(400).json({ error: 'Enter the transaction ID of the refund you sent.' });
  o.refund.status = 'sent'; o.refund.sentAt = new Date().toISOString(); o.refund.sentBy = req.user.name; o.refund.sentRef = ref;
  o.updatedAt = o.refund.sentAt;
  logAudit(req, 'refund.sent', o.id + ' ref ' + ref);
  emailStatus(o, 'refunded');
  save();
  res.json(o);
});
app.put('/api/admin/orders/:id/eta', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  if (!['paid', 'processing', 'shipped'].includes(o.status)) return res.status(400).json({ error: 'An estimate can only be set on open orders.' });
  setEta(o, req.body || {}, req.user.name);
  addTrack(o, o.status, '', 'Delivery estimate updated');
  logAudit(req, 'order.eta', o.id);
  save();
  res.json(o);
});
// Admin posts a location update, e.g. "Hastings checkpoint" — time is stamped by the server
app.post('/api/admin/orders/:id/tracking', (req, res) => {
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  if (['delivered', 'cancelled'].includes(o.status)) return res.status(400).json({ error: 'This order is closed.' });
  const location = String((req.body || {}).location || '').trim().slice(0, 120);
  const note = String((req.body || {}).note || '').trim().slice(0, 200);
  if (!location) return res.status(400).json({ error: 'Enter the package\'s current location.' });
  addTrack(o, o.status, location, note || 'Location update');
  o.updatedAt = new Date().toISOString();
  save();
  res.json(o);
});

/* payments admin */
app.get('/api/admin/payments', (req, res) => {
  const list = [...db.payments].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map((p) => {
    const o = db.orders.find((x) => x.id === p.orderId);
    const u = o ? db.users.find((x) => x.id === o.userId) : null;
    return { ...p, orderTotalUSD: o ? o.totalUSD : 0, customerName: u ? u.name : '', orderStatus: o ? o.status : '' };
  });
  res.json(list);
});
// admin acts on a payment (complete / fail) — the ADMIN side of payments
app.post('/api/admin/payments/:id', (req, res) => {
  const p = db.payments.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Payment not found.' });
  const { action, note } = req.body || {};
  const o = db.orders.find((x) => x.id === p.orderId);
  const nowIso = new Date().toISOString();
  if (o && o.status === 'cancelled') return res.status(400).json({ error: 'This order was cancelled, so its payment can no longer be verified.' });
  if (action === 'complete') {
    p.status = 'completed';
    p.note = note || 'Verified by admin';
    p.updatedAt = nowIso;
    if (o) {
      o.paymentStatus = 'paid';
      if (o.status === 'awaiting_payment') o.status = 'paid';
      o.updatedAt = nowIso;
    }
  } else if (action === 'fail') {
    p.status = 'failed';
    p.note = note || 'Rejected by admin';
    p.updatedAt = nowIso;
    if (o) { o.paymentStatus = 'failed'; o.updatedAt = nowIso; }
  } else return res.status(400).json({ error: 'Invalid action.' });
  save();
  res.json({ ok: true, payment: p, order: o });
});
// admin records a manual payment (cash, POS, transfer received) — ADMIN side
app.post('/api/admin/payments', (req, res) => {
  const { orderId, amountUSD, method, note } = req.body || {};
  const o = db.orders.find((x) => x.id === orderId);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const amt = roundUSD(parseFloat(amountUSD));
  if (!(amt > 0)) return res.status(400).json({ error: 'Enter a valid amount.' });
  const nowIso = new Date().toISOString();
  const p = {
    id: uid('PAY'), orderId, amountUSD: amt, currency: 'USD',
    method: method || 'manual', side: 'admin', status: 'completed',
    reference: 'ADM-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    note: String(note || 'Recorded by admin').slice(0, 200),
    exchangeRate: o.exchangeRate || db.settings.exchangeRate,
    createdAt: nowIso, updatedAt: nowIso
  };
  db.payments.push(p);
  o.paymentStatus = 'paid';
  if (o.status === 'awaiting_payment') o.status = 'paid';
  o.updatedAt = nowIso;
  save();
  res.json({ ok: true, payment: p, order: o });
});

/* users admin */
app.get('/api/admin/users', (req, res) => {
  const list = db.users.filter((u) => !u.deletedAt).map((u) => {
    const orders = db.orders.filter((o) => o.userId === u.id);
    const spend = round2(orders.filter((o) => o.paymentStatus === 'paid').reduce((s, o) => s + o.totalUSD, 0));
    const { salt, passwordHash, reset, ...rest } = u;
    return { ...rest, orders: orders.length, spendUSD: spend };
  }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(list);
});

/* ---- clean-up tools for the owner: block / delete customers, delete test orders, start fresh ---- */
const needOwner = (req, res, what) => { if (req.user.adminRole !== 'owner') { res.status(403).json({ error: `Only the store owner can ${what}.` }); return false; } return true; };
const OPEN_STATES = ['awaiting_payment', 'paid', 'processing', 'shipped'];
function restoreStock(o) {
  if (!OPEN_STATES.includes(o.status)) return;   // cancelled orders were already put back; delivered goods have left the shelf
  for (const i of o.items || []) { const p = db.products.find((x) => x.id === i.productId); if (p) p.stock = (p.stock || 0) + (i.qty || 0); }
}
function dropOrder(o) {
  db.orders = db.orders.filter((x) => x.id !== o.id);
  db.payments = db.payments.filter((p) => p.orderId !== o.id);
  db.notifications = (db.notifications || []).filter((n) => n.orderId !== o.id);
}
app.put('/api/admin/users/:id/block', (req, res) => {
  const u = db.users.find((x) => x.id === req.params.id && !x.deletedAt);
  if (!u || u.role !== 'customer') return res.status(404).json({ error: 'Customer not found.' });
  const blocked = !!(req.body || {}).blocked;
  u.active = !blocked;
  if (blocked) revokeUserTokens(u.id);
  logAudit(req, blocked ? 'customer.block' : 'customer.unblock', u.email);
  save();
  res.json({ ok: true, active: u.active });
});
app.delete('/api/admin/users/:id', (req, res) => {
  if (!needOwner(req, res, 'delete customers')) return;
  const u = db.users.find((x) => x.id === req.params.id && !x.deletedAt);
  if (!u || u.role !== 'customer') return res.status(404).json({ error: 'Customer not found.' });
  if (db.orders.some((o) => o.userId === u.id && OPEN_STATES.includes(o.status))) return res.status(400).json({ error: 'This customer has orders in progress. Finish or cancel them first (or block the account instead).' });
  const label = u.email;
  revokeUserTokens(u.id);
  db.notifications = (db.notifications || []).filter((n) => n.userId !== u.id);
  db.pushTokens = (db.pushTokens || []).filter((t) => t.userId !== u.id);
  u.name = 'Deleted customer'; u.email = `deleted-${u.id}@deleted.invalid`; u.phone = ''; u.city = '';
  u.passwordHash = ''; u.salt = ''; u.deletedAt = new Date().toISOString(); u.reset = null; u.viewed = [];
  logAudit(req, 'customer.delete', label);
  save();
  res.json({ ok: true });
});
app.delete('/api/admin/orders/:id', (req, res) => {
  if (!needOwner(req, res, 'delete orders')) return;
  const o = db.orders.find((x) => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found.' });
  const money = db.payments.some((p) => p.orderId === o.id && ['completed', 'submitted'].includes(p.status));
  if (o.refund && o.refund.status === 'pending') return res.status(400).json({ error: 'This order still has a refund to send. Send it first.' });
  if (!['cancelled', 'delivered'].includes(o.status) && money) return res.status(400).json({ error: 'A payment is attached to this order. Cancel the order first (the customer is refunded), then delete it.' });
  restoreStock(o);
  dropOrder(o);
  logAudit(req, 'order.delete', o.id + ' (' + o.status + ')');
  save();
  res.json({ ok: true });
});
// "Start fresh" before launch: removes every order, payment and notification. Customers, products and stock levels are left alone.
app.post('/api/admin/reset-test-data', (req, res) => {
  if (!needOwner(req, res, 'clear the store data')) return;
  if (String((req.body || {}).confirm || '').trim() !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm.' });
  if (db.orders.some((o) => o.refund && o.refund.status === 'pending')) return res.status(400).json({ error: 'There are refunds still to send. Send them first.' });
  const n = { orders: db.orders.length, payments: db.payments.length };
  db.orders = []; db.payments = []; db.notifications = []; db.searchStats = [];
  db.products.forEach((p) => { p.views = 0; });
  db.users.forEach((u) => { u.viewed = []; });
  logAudit(req, 'store.reset', `${n.orders} orders, ${n.payments} payments`);
  save();
  res.json({ ok: true, ...n });
});

/* ---- feedback from testers ---- */
if (!Array.isArray(db.feedback)) db.feedback = [];
app.post('/api/feedback', (req, res) => {
  if (limited(req, 'feedback', 6, 60 * 60000)) return res.status(429).json({ error: 'Thanks! You have sent a lot of feedback in a short time. Please try again later.' });
  const b = req.body || {};
  const message = String(b.message || '').trim().slice(0, 1500);
  if (message.length < 5) return res.status(400).json({ error: 'Please tell us a little more (at least 5 characters).' });
  const kind = ['bug', 'idea', 'confusing', 'love'].includes(b.kind) ? b.kind : 'idea';
  const me = currentUser(req);
  const contact = String(b.contact || (me && me.email) || '').trim().slice(0, 120);
  const f = {
    id: uid('F'), kind, message, contact, status: 'new', createdAt: new Date().toISOString(),
    page: String(b.page || '').slice(0, 200), device: String(b.device || '').slice(0, 160),
    userId: me ? me.id : null, name: me ? me.name : ''
  };
  db.feedback.push(f);
  if (db.feedback.length > 500) db.feedback.splice(0, db.feedback.length - 500);
  save();
  notify('feedback alert', alertTargets(), () => mailer.feedbackAlert(f));
  res.json({ ok: true });
});
app.get('/api/admin/feedback', (req, res) => res.json([...db.feedback].reverse()));
app.put('/api/admin/feedback/:id', (req, res) => {
  const f = db.feedback.find((x) => x.id === req.params.id);
  if (!f) return res.status(404).json({ error: 'Not found.' });
  f.status = (req.body || {}).status === 'done' ? 'done' : 'new';
  save();
  res.json(f);
});
app.delete('/api/admin/feedback/:id', (req, res) => {
  db.feedback = db.feedback.filter((x) => x.id !== req.params.id);
  save();
  res.json({ ok: true });
});

/* coupons admin */
app.get('/api/admin/coupons', (req, res) => res.json(db.coupons));
app.post('/api/admin/coupons', (req, res) => {
  const { code, percent } = req.body || {};
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pc = parseInt(percent, 10);
  if (!c || !(pc > 0 && pc <= 90)) return res.status(400).json({ error: 'Enter a code and a percent between 1 and 90.' });
  if (db.coupons.find((x) => x.code === c)) return res.status(400).json({ error: 'Coupon already exists.' });
  const coupon = { code: c, percent: pc, active: true, createdAt: new Date().toISOString(), createdBy: req.user.name, createdById: req.user.id };
  db.coupons.push(coupon);
  logAudit(req, 'coupon.create', c + ' ' + pc + '%');
  save();
  res.json(coupon);
});
app.delete('/api/admin/coupons/:code', (req, res) => {
  const c = db.coupons.find((x) => x.code === req.params.code.toUpperCase());
  if (!c) return res.status(404).json({ error: 'Coupon not found.' });
  c.active = false;
  logAudit(req, 'coupon.deactivate', c.code);
  save();
  res.json({ ok: true });
});
// Permanently remove a coupon (past orders keep the code they used).
app.delete('/api/admin/coupons/:code/remove', (req, res) => {
  const code = req.params.code.toUpperCase();
  const i = db.coupons.findIndex((x) => x.code === code);
  if (i < 0) return res.status(404).json({ error: 'Coupon not found.' });
  db.coupons.splice(i, 1);
  logAudit(req, 'coupon.remove', code);
  save();
  res.json({ ok: true });
});

/* push broadcast (admin): a campaign message to every customer's phone */
app.get('/api/admin/push', (req, res) => {
  const cust = new Set(db.users.filter((u) => u.role !== 'admin' && u.active !== false && !u.deletedAt && u.notifyDeals !== false).map((u) => u.id));
  res.json({ devices: db.pushTokens.filter((t) => cust.has(t.userId)).length, log: db.pushLog.slice(-10).reverse() });
});
app.post('/api/admin/push/broadcast', (req, res) => {
  if (limited(req, 'bcast', 10, 60 * 60000)) return res.status(429).json({ error: 'Too many broadcasts this hour. Please wait.' });
  const { title, body, productId } = req.body || {};
  const t = String(title || '').trim().slice(0, 60), b = String(body || '').trim().slice(0, 180);
  if (t.length < 3 || b.length < 3) return res.status(400).json({ error: 'Please write a title and a message.' });
  const p = productId ? db.products.find((x) => x.id === productId) : null;
  if (productId && !p) return res.status(400).json({ error: 'That product was not found.' });
  const ids = db.users.filter((u) => u.role !== 'admin' && u.active !== false && !u.deletedAt && u.notifyDeals !== false).map((u) => u.id);
  const link = p ? '#/product/' + p.id : '#/shop';
  const sent = pushToUsers(ids, { title: t, body: b, link, image: p ? p.image : '' });
  for (const id of ids) db.notifications.push({ id: uid('N'), userId: id, readAt: null, createdAt: new Date().toISOString(), type: 'custom', title: t, body: b, link, ...(p ? { productId: p.id } : {}) });
  for (const id of ids) { const mine = db.notifications.filter((x) => x.userId === id); if (mine.length > 60) { const drop = new Set(mine.slice(0, mine.length - 60).map((x) => x.id)); db.notifications = db.notifications.filter((x) => !drop.has(x.id)); } }
  db.pushLog.push({ at: new Date().toISOString(), by: req.user.name, title: t, body: b, product: p ? p.name : '', devices: sent });
  if (db.pushLog.length > 50) db.pushLog.splice(0, db.pushLog.length - 50);
  logAudit(req, 'push.broadcast', t);
  save();
  res.json({ ok: true, devices: sent });
});

/* order-alert email address (owner only; never part of the public settings) */
app.get('/api/admin/alerts', (req, res) => {
  res.json({ email: db.settings.alertEmail || '', sendingTo: alertTargets(), emailConfigured: mailer.configured() });
});
app.put('/api/admin/alerts', (req, res) => {
  if (req.user.adminRole !== 'owner') return res.status(403).json({ error: 'Only the store owner can change where alerts are sent.' });
  const raw = String((req.body || {}).email || '').trim();
  const list = raw ? raw.split(/[,;\s]+/).filter(Boolean) : [];
  if (list.length > 3 || list.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 120)) return res.status(400).json({ error: 'Enter up to 3 valid email addresses, separated by commas.' });
  db.settings.alertEmail = list.join(', ');
  logAudit(req, 'alerts.update', list.length ? `${list.length} address(es)` : 'cleared');
  save();
  res.json({ email: db.settings.alertEmail, sendingTo: alertTargets(), emailConfigured: mailer.configured() });
});
app.post('/api/admin/alerts/test', async (req, res) => {
  if (!mailer.configured()) return res.status(400).json({ error: 'No email service is set up on the server yet (BREVO_API_KEY and MAIL_FROM in Render).' });
  const to = alertTargets();
  if (!to.length) return res.status(400).json({ error: 'Enter an alert email address first, and save it.' });
  try { for (const a of to) await mailer.sendMail({ to: a, ...mailer.testEmail() }); res.json({ ok: true, sentTo: to }); }
  catch (e) { res.status(502).json({ error: 'The email service refused it: ' + e.message.replace(/[A-Za-z0-9_-]{24,}/g, '…').slice(0, 160) }); }
});

/* settings admin */
app.put('/api/admin/settings', (req, res) => {
  const b = req.body || {};
  const s = db.settings;
  let newPay = null;
  if (b.paymentDetails != null) {
    if (req.user.adminRole !== 'owner') return res.status(403).json({ error: 'Only the store owner can change where customers send payments.' });
    const r = parsePaymentDetails(b.paymentDetails);
    if (r.error) return res.status(400).json({ error: r.error });
    newPay = r.value;
  }
  if (newPay && JSON.stringify(newPay) !== JSON.stringify(s.paymentDetails)) {
    const sum = (d) => `bank ${d.bank.bankName ? d.bank.bankName + ' ' + mask(d.bank.accountNumber) : 'none'}; momo ${d.momo.map((m) => m.provider + ' ' + mask(m.number)).join(', ') || 'none'}`;
    logAudit(req, 'payment-details.update', `${sum(s.paymentDetails)} -> ${sum(newPay)}`);
    s.paymentDetails = newPay;
  }
  if (b.storeName != null) s.storeName = String(b.storeName).slice(0, 60);
  if (b.beta != null) { s.beta = !!b.beta; logAudit(req, 'beta.' + (s.beta ? 'on' : 'off'), ''); }
  if (b.exchangeRate != null) {
    const r = parseFloat(b.exchangeRate);
    if (!(r > 0) || r > 100000) return res.status(400).json({ error: 'Enter a valid exchange rate (Le per $1).' });
    if (r !== s.exchangeRate) {
      s.rateHistory.push({ at: new Date().toISOString(), rate: r, by: req.user.name, from: s.exchangeRate });
      if (s.rateHistory.length > 50) s.rateHistory.shift();
      logAudit(req, 'rate.update', `${s.exchangeRate} -> ${r}`);
      s.exchangeRate = r;
    }
  }
  if (b.freeShippingOverSLE != null && b.freeShippingOverSLE !== '') {
    const f = parseFloat(b.freeShippingOverSLE);
    if (!(f >= 0) || f > 100000000) return res.status(400).json({ error: 'Enter a valid free-delivery amount (0 turns it off).' });
    if (round2(f) !== s.freeShippingOverSLE) logAudit(req, 'delivery.freeover', `Le ${s.freeShippingOverSLE} -> Le ${round2(f)}`);
    s.freeShippingOverSLE = round2(f);
  }
  if (Array.isArray(b.deliveryZones)) {
    const zones = [], seen = new Set();
    for (const z of b.deliveryZones.slice(0, 12)) {
      const name = clean(z && z.name, 40);
      if (!name) continue;
      if (seen.has(name.toLowerCase())) return res.status(400).json({ error: `Delivery area “${name}” is listed twice.` });
      seen.add(name.toLowerCase());
      const fee = parseFloat(z.feeSLE);
      if (!(fee >= 0) || fee > 10000000) return res.status(400).json({ error: `Enter a valid delivery fee for “${name}”.` });
      zones.push({ name, feeSLE: round2(fee), freeOverSLE: s.freeShippingOverSLE });
    }
    if (!zones.length) return res.status(400).json({ error: 'Add at least one delivery area.' });
    s.deliveryZones = zones;
    s.shippingFeeSLE = zones[0].feeSLE; // the first area stays the default
    logAudit(req, 'delivery.update', zones.map((z) => `${z.name}: Le ${z.feeSLE}`).join('; '));
  }
  if (b.season && typeof b.season === 'object') {
    const q = b.season, cur = db.settings.season;
    const theme = String(q.theme || 'none');
    if (!SEASON_THEMES.includes(theme)) return res.status(400).json({ error: 'Unknown season theme.' });
    const dateOk = (d) => d === '' || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)));
    const start = String(q.start || ''), end = String(q.end || '');
    if (!dateOk(start) || !dateOk(end)) return res.status(400).json({ error: 'Enter the season dates as day / month / year.' });
    if (start && end && end < start) return res.status(400).json({ error: 'The season end date is before the start date.' });
    let code = String(q.couponCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
    let pct = parseInt(q.couponPercent, 10);
    if (code) {
      if (!(pct > 0 && pct <= 90)) return res.status(400).json({ error: 'Enter a sale discount between 1% and 90%.' });
      let cp = db.coupons.find((x) => x.code === code);
      if (!cp) { cp = { code, percent: pct, active: true, createdAt: new Date().toISOString(), season: true }; db.coupons.push(cp); }
      else { cp.percent = pct; cp.active = true; }
    } else pct = 0;
    const next = { theme, enabled: !!q.enabled, start, end, headline: clean(q.headline, 60), subline: clean(q.subline, 140), couponCode: code, couponPercent: pct, preview: !!q.preview };
    logAudit(req, 'season.update', `${theme} ${next.enabled ? 'on' : 'off'} ${start || '-'}..${end || '-'} ${code || 'no coupon'} ${pct || ''}`);
    db.settings.season = { ...cur, ...next };
  }
  applyRate(); // re-derive every USD figure from the Le prices
  if (Array.isArray(b.categories) && b.categories.length) s.categories = b.categories.map((c) => String(c).slice(0, 40)).slice(0, 12);
  save();
  res.json(publicSettings());
});
app.get('/api/admin/rate-history', (req, res) => res.json([...db.settings.rateHistory].reverse().slice(0, 30)));

/* clean addresses for the policy pages (store listings and emails need a normal link) */
const toLegal = (hash) => (req, res) => { res.statusCode = 302; res.setHeader('Location', '/#/' + hash); res.end(); };
app.get('/privacy', toLegal('privacy'));
app.get('/terms', toLegal('terms'));

/* SPA fallback */
app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`ZUPA running on http://0.0.0.0:${PORT}`);
});
