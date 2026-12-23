/* ==================== ZUPA · Online Store SPA ==================== */
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FALLBACK_IMG = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22%3E%3Crect width=%22200%22 height=%22200%22 fill=%22%23fff1e6%22/%3E%3Ccircle cx=%22100%22 cy=%22100%22 r=%2252%22 fill=%22%23ea580c%22/%3E%3Ctext x=%22100%22 y=%22115%22 font-family=%22Arial%22 font-size=%2238%22 font-weight=%22bold%22 fill=%22white%22 text-anchor=%22middle%22%3EZ%3C/text%3E%3C/svg%3E";

const METHOD = {
  monime: { label: 'Card / mobile money', icon: '💳' },
  card: { label: 'Card payment', icon: '💳' },
  momo: { label: 'Mobile Money', icon: '📱' },
  bank: { label: 'Bank transfer', icon: '🏦' },
  cod: { label: 'Cash on delivery', icon: '💵' },
  manual: { label: 'Manual entry', icon: '📝' }
};
const ORDER_FLOW = ['awaiting_payment', 'paid', 'processing', 'shipped', 'delivered'];
const ORDER_LABELS = {
  awaiting_payment: 'Awaiting payment', paid: 'Paid', processing: 'Processing',
  shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled'
};
const NEXT_STATUS = { paid: 'processing', processing: 'shipped', shipped: 'delivered' };

function guardImages(root) {
  $$('img', root).forEach(img => {
    img.addEventListener('error', () => { img.src = FALLBACK_IMG; }, { once: true });
  });
}
const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtDate = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// Dollar amounts must stay precise (not rounded to cents), otherwise Le 200 turns into Le 199.99.
const round2 = (n) => Math.round(n * 1e8) / 1e8;

/* ---------- state ---------- */
const store = {
  // Admin sign-ins live only in this browser tab (sessionStorage); customer sign-ins are remembered (localStorage).
  // So an admin window and a customer window can be open side by side without overwriting each other.
  get token() { try { return sessionStorage.getItem('lm_token') || localStorage.getItem('lm_token') || ''; } catch { return ''; } },
  set token(v) {
    try {
      if (!v) { sessionStorage.removeItem('lm_token'); localStorage.removeItem('lm_token'); }
    } catch { /* storage unavailable */ }
  },
  saveToken(v, role) {
    try {
      if (role === 'admin') sessionStorage.setItem('lm_token', v);
      else { sessionStorage.removeItem('lm_token'); localStorage.setItem('lm_token', v); }
    } catch { /* storage unavailable */ }
  },
  get currency() { return 'SLE'; }, // Leones only for now
  set currency(v) { /* ignored */ },
  get cart() { try { return JSON.parse(localStorage.getItem('lm_cart')) || []; } catch { return []; } },
  set cart(v) { localStorage.setItem('lm_cart', JSON.stringify(v)); updateBadges(); },
  get wishlist() { try { return JSON.parse(localStorage.getItem('lm_wishlist')) || []; } catch { return []; } },
  set wishlist(v) { localStorage.setItem('lm_wishlist', JSON.stringify(v)); updateBadges(); }
};
const state = { user: null, settings: { storeName: 'ZUPA', exchangeRate: 23.5, shippingFeeUSD: 7.5, freeShippingOverUSD: 75, categories: [] }, products: [] };
let checkoutState = { method: 'momo', coupon: null, zone: '' };

// Resize photos in the browser before upload so product pages load fast (max 1000px, JPEG)
async function shrinkImage(f) {
  const raw = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
  if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return raw;
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = raw; });
    const k = Math.min(1, 1000 / Math.max(img.width, img.height));
    if (k === 1 && f.size < 250000) return raw;
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', 0.82);
    return out.length < raw.length ? out : raw;
  } catch { return raw; }
}

// A random id kept on this device, sent with every request so the store can give each coupon one use per device.
let memDevice = '';
function deviceId() {
  try {
    let d = localStorage.getItem('zupa_dev');
    if (!/^[A-Za-z0-9]{16,64}$/.test(d || '')) { d = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('zupa_dev', d); }
    return d;
  } catch {
    if (!memDevice) memDevice = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');   // storage blocked: still unique to this page load
    return memDevice;
  }
}
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {   // callers already pass full '/api/...' paths
    method,
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId(), ...(store.token ? { Authorization: 'Bearer ' + store.token } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && store.token && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
    // The server no longer knows this sign-in (restart, expiry, signed out elsewhere): drop it and ask for a fresh one.
    store.token = ''; state.user = null;
    try { syncHeader(); } catch { /* header not ready */ }
    const back = location.hash && !/^#\/(login|register)/.test(location.hash) ? location.hash.replace(/^#\/?/, '') : '';
    toast('Your session expired. Please sign in again.', 'warn');
    go('#/login' + (back ? '?next=' + encodeURIComponent(back) : ''));
    throw new Error('Your session expired. Please sign in again.');
  }
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}
function go(h) { if (location.hash === h) route(); else location.hash = h; }
async function refreshProducts() { try { state.products = await api('/api/products'); } catch { /* ignore */ } }

/* ---------- money / display ---------- */
const ETA_OPTIONS = [['2h', 'Within 2 hours'], ['4h', 'Within 4 hours'], ['1d', 'Within 1 day'], ['1-2d', '1–2 days'], ['2-3d', '2–3 days'], ['3-5d', '3–5 days']];
function fmtEta(eta) {
  if (!eta) return '';
  const a = new Date(eta.from), b = new Date(eta.to);
  const day = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = (d) => d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });
  const today = new Date().toDateString();
  if (b - a <= 8 * 3600000 && a.toDateString() === b.toDateString()) return `${a.toDateString() === today ? 'Today' : day(a)}, ${time(a)} – ${time(b)}`;
  return a.toDateString() === b.toDateString() ? day(a) : `${day(a)} – ${day(b)}`;
}
function money(usd, frozenRate) {
  const rate = frozenRate || state.settings.exchangeRate || 23.5;
  // The store shows Leones (Le) only for now. Prices are still kept in dollars internally, so a dollar view can come back later.
  return 'Le ' + (usd * rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function moneyCompact(usd) {
  const rate = state.settings.exchangeRate || 23.5;
  const v = usd * rate;
  return v >= 1000 ? 'Le ' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : 'Le ' + Math.round(v);
}
function secondCurrency(usd) {
  return ''; // second currency hidden while the store is Leones only
}
function stars(r) {
  const v = Math.round(r || 0);
  return '<span class="stars">' + '★'.repeat(v) + '<span class="off">' + '★'.repeat(5 - v) + '</span></span>';
}
// Current price, with the old price crossed out and a -% badge when the item is on sale.
function priceHtml(p) {
  if (!(p.wasPriceUSD > p.priceUSD)) return money(p.priceUSD);
  const pct = Math.round(((p.wasPriceUSD - p.priceUSD) / p.wasPriceUSD) * 100);
  return `${money(p.priceUSD)}<span class="price-was">${money(p.wasPriceUSD)}</span><span class="deal-badge">-${pct}%</span>`;
}
function pill(status) { return `<span class="pill ${esc(status)}">${esc(String(status).replace(/_/g, ' '))}</span>`; }

/* ---------- toast / modal ---------- */
function toast(msg, type = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.innerHTML = (type === 'err' ? '⚠️ ' : type === 'warn' ? '⏳ ' : '✅ ') + esc(msg);
  $('#toastRoot').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.3s'; setTimeout(() => t.remove(), 320); }, 3200);
}
function openModal(html, cls = '', onDismiss) {
  const b = document.createElement('div');
  b.className = 'modal-backdrop';
  b.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  const dismiss = () => { b.remove(); if (onDismiss) onDismiss(); };
  b.addEventListener('click', (e) => { if (e.target === b) dismiss(); });
  $('#modalRoot').appendChild(b);
  $$('.modal-x', b).forEach(x => x.addEventListener('click', dismiss));
  return b;
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function confirmDialog(title, message, onOk, danger = false) {
  const m = openModal(`
    <div class="modal-head"><h3>${esc(title)}</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <p style="color:var(--ink-2);margin-bottom:18px">${esc(message)}</p>
      <div style="display:flex;gap:10px;justify-content:flex-end">
        <button class="btn ghost" id="cfNo">Cancel</button>
        <button class="btn ${danger ? 'danger' : ''}" id="cfYes">Confirm</button>
      </div>
    </div>`);
  $('#cfNo', m).addEventListener('click', () => m.remove());
  $('#cfYes', m).addEventListener('click', async () => {
    const btn = $('#cfYes', m); btn.disabled = true; btn.textContent = 'Working…';
    try { await onOk(); m.remove(); } catch (e) { btn.disabled = false; btn.textContent = 'Confirm'; toast(e.message, 'err'); }
  });
}

/* ---------- header ---------- */
function cartCount() { return store.cart.reduce((s, i) => s + i.qty, 0); }
function updateBadges() {
  const cb = $('#cartBadge'), c = cartCount();
  cb.hidden = !c; cb.textContent = c;
  const wb = $('#wishBadge'), w = store.wishlist.length;
  wb.hidden = !w; wb.textContent = w;
  const tb = $('#tabCartBadge'); if (tb) { tb.hidden = !c; tb.textContent = c; }
}
const isAdmin = () => !!(state.user && state.user.role === 'admin');
const AVATARS = [
  ['lion', '🦁', '#fde68a'], ['elephant', '🐘', '#e0e7ff'], ['leopard', '🐆', '#fed7aa'], ['parrot', '🦜', '#bbf7d0'],
  ['chimp', '🐒', '#fecaca'], ['turtle', '🐢', '#d9f99d'], ['fish', '🐟', '#bae6fd'], ['palm', '🌴', '#a7f3d0'],
  ['sun', '☀️', '#fef08a'], ['coffee', '☕', '#e7d5c3'], ['drum', '🥁', '#fbcfe8'], ['star', '⭐', '#fde68a'],
  ['heart', '❤️', '#fecdd3'], ['rocket', '🚀', '#ddd6fe'], ['crown', '👑', '#fcd34d'], ['flame', '🔥', '#fdba74']
];
function avatarBubble(u, px) {
  const a = null;   // initials only
  const base = `width:${px}px;height:${px}px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:none;`;
  if (a) return `<span class="av-bubble" style="${base}background:${a[2]};font-size:${Math.round(px * 0.58)}px;line-height:1">${a[1]}</span>`;
  const ini = u && u.name ? u.name.trim().charAt(0).toUpperCase() : '👤';
  return `<span class="av-bubble" style="${base}background:var(--brand);color:#fff;font-weight:800;font-size:${Math.round(px * 0.5)}px">${esc(ini)}</span>`;
}
function syncHeader() {
  if (typeof applySeason === 'function') applySeason();
  const ub = $('#userBtn'); if (ub) ub.innerHTML = (state.user ? avatarBubble(state.user, 26) : '👤') + ' <span id="userLabel"></span>';
  const annFree = $('#annFree'); if (annFree && state.settingsLoaded && state.settings.freeShippingOverUSD) annFree.textContent = money(state.settings.freeShippingOverUSD);
  document.body.classList.toggle('is-admin', isAdmin());
  document.body.classList.toggle('is-guest', !state.user);
  $('#userLabel').textContent = state.user ? state.user.name.split(' ')[0] : 'Sign in';
  $('#adminNav').hidden = !(state.user && state.user.role === 'admin');
  const fa = $('#footAdmin'); if (fa) fa.hidden = !(state.user && state.user.role === 'admin');
  updateBadges();
  if (typeof syncBeta === 'function' && state.settings) syncBeta();
  if (typeof renderTabbar === 'function') renderTabbar();
  const bell = $('#bellBtn'); if (bell) bell.hidden = !state.user || isAdmin();
  if (state.user && !isAdmin()) loadNotifs(); else { const bb = $('#bellBadge'); if (bb) bb.hidden = true; }
}

/* ---------- bottom tab bar (phones) ---------- */
const TAB_ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cats: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  deals: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 7H6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'
};
function renderTabbar(root) {
  const bar = $('#tabbar'); if (!bar) return;
  root = root || (location.hash || '#/').replace(/^#\/?/, '').split(/[/?]/)[0] || 'home';
  const tab = (key, href, icon, label, on, extra) => `<a href="${href}" class="${on ? 'on' : ''}" ${key ? `data-tab="${key}"` : ''}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[icon]}</svg><span>${label}</span>${extra || ''}</a>`;
  const me = ['login', 'register', 'orders', 'order', 'wishlist'].includes(root);
  if (isAdmin()) {
    bar.innerHTML = tab('', '#/', 'home', 'Store', root === 'home') + tab('', '#/admin', 'shield', 'Admin', root === 'admin') + tab('me', '#/', 'user', 'Me', false);
  } else {
    const c = cartCount();
    bar.innerHTML = tab('', '#/', 'home', 'Shop', root === 'home') + tab('', '#/categories', 'cats', 'Categories', root === 'categories' || root === 'shop')
      + (dealsList().length ? tab('', '#/deals', 'deals', 'Deals', root === 'deals') : '') + tab('', '#/cart', 'cart', 'Cart', root === 'cart', `<i class="tb-badge" id="tabCartBadge" ${c ? '' : 'hidden'}>${c}</i>`)
      + tab('me', '#/', 'user', 'Me', me);
  }
  const dn = $('#dealsNav'); if (dn) dn.hidden = !dealsList().length;   // desktop menu: show Deals only when there are price drops
  const meBtn = bar.querySelector('[data-tab="me"]');
  if (meBtn) meBtn.addEventListener('click', (e) => { e.preventDefault(); accountMenu(); });
}

/* ---------- beta tag + feedback button ---------- */
function syncBeta() {
  const on = state.settings.beta !== false && !(state.user && state.user.role === 'admin');
  const tag = $('#betaTag'); if (tag) tag.hidden = state.settings.beta === false;
  let fab = $('#fbFab');
  if (!fab) {
    fab = document.createElement('button'); fab.id = 'fbFab'; fab.className = 'fb-fab'; fab.type = 'button';
    fab.innerHTML = '💬 Feedback'; fab.addEventListener('click', openFeedback); document.body.appendChild(fab);
  }
  fab.hidden = !on;
}
/* ---------- seasons ----------
   The DESIGNS live here in code (THEMES). The owner chooses which one is on, the dates and the sale
   in Admin > Settings > Season, and the server says whether it is live today (state.settings.seasonLive).
   To add a season (Easter, Halloween...): add an id to SEASON_THEMES in server.js, a block here in THEMES,
   and a body[data-season="..."] block in styles.css. */
/* Shared SVG paint (gradients, glow) for the season artwork. Lives once in the page so every copy of the artwork can use it. */
const SEASON_DEFS = (() => {
  const orb = (id, a, b, c) => `<radialGradient id="${id}" cx=".34" cy=".3" r=".8"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`;
  const halo = (id, c) => `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity=".95"/><stop offset=".4" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  return `<svg id="seasonDefs" width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><defs>
    <linearGradient id="xTier" x1="0" x2="1"><stop offset="0" stop-color="#36c06a"/><stop offset=".42" stop-color="#17803f"/><stop offset="1" stop-color="#06401f"/></linearGradient>
    <linearGradient id="xTierShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#001a08" stop-opacity="0"/><stop offset=".7" stop-color="#001a08" stop-opacity=".18"/><stop offset="1" stop-color="#001a08" stop-opacity=".6"/></linearGradient>
    <linearGradient id="xSnow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#cfe2fb"/></linearGradient>
    <linearGradient id="xTrunk" x1="0" x2="1"><stop offset="0" stop-color="#a66a38"/><stop offset=".5" stop-color="#6b3f1c"/><stop offset="1" stop-color="#34200f"/></linearGradient>
    ${orb('xStar', '#fffbe0', '#fbbf24', '#b45309')}
    ${orb('xBR', '#ffb4b4', '#e11d2e', '#7f0d18')}${orb('xBG', '#fff0b0', '#f2b21a', '#9a5b05')}${orb('xBB', '#cdeeff', '#2f9be8', '#0c4a8a')}${orb('xBP', '#f3d1ff', '#a855f7', '#581c87')}
    ${orb('xLR', '#ffd0d0', '#ff3b3b', '#a30d0d')}${orb('xLG', '#d6ffd9', '#2fd458', '#0a6b25')}${orb('xLY', '#fff8c4', '#ffc928', '#a86a00')}${orb('xLB', '#d5f1ff', '#3aa9ff', '#0b4f94')}
    ${halo('xHR', '#ff4d4d')}${halo('xHG', '#3cf06a')}${halo('xHY', '#ffd23f')}${halo('xHB', '#4db8ff')}${halo('xHW', '#ffffff')}
    <linearGradient id="xGiftR" x1="0" x2="1"><stop offset="0" stop-color="#f25a5a"/><stop offset="1" stop-color="#9b1c1c"/></linearGradient>
    <linearGradient id="xGiftB" x1="0" x2="1"><stop offset="0" stop-color="#6bb4ff"/><stop offset="1" stop-color="#1e4fb8"/></linearGradient>
    <linearGradient id="xGiftG" x1="0" x2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#d27a08"/></linearGradient>
    <linearGradient id="xRib" x1="0" x2="1"><stop offset="0" stop-color="#fff2b8"/><stop offset=".5" stop-color="#f4c542"/><stop offset="1" stop-color="#b9810b"/></linearGradient>
    <linearGradient id="xHill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9defa"/></linearGradient>
    <linearGradient id="xHill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9f2ff"/><stop offset="1" stop-color="#9dbdf0"/></linearGradient>
    <linearGradient id="xFlakeG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#bfe4ff"/></linearGradient>
    <radialGradient id="xGround"><stop offset="0" stop-color="#0a2a5e" stop-opacity=".45"/><stop offset="1" stop-color="#0a2a5e" stop-opacity="0"/></radialGradient>
  </defs></svg>`;
})();
/* A snow crystal. In the banner it tumbles in 3D (see .sb-flake in styles.css). */
const flakeSVG = (sz, op) => `<svg viewBox="0 0 64 64" width="${sz}" height="${sz}" fill="none" stroke="url(#xFlakeG)" stroke-width="2.4" stroke-linecap="round" style="opacity:${op}" aria-hidden="true"><g>${[0, 60, 120].map(a => `<g transform="rotate(${a} 32 32)"><path d="M32 4v56"/><path d="M32 13l-8-7M32 13l8-7M32 51l-8 7M32 51l8 7M32 24l-6-5M32 24l6-5M32 40l-6 5M32 40l6 5"/></g>`).join('')}<circle cx="32" cy="32" r="5" fill="url(#xFlakeG)" stroke="none" opacity=".55"/></g></svg>`;
/* The tree: lit from the left, shaded on the right, glass baubles, twinkling lights, snow on the branches and gifts at the foot. */
const TREE_SVG = (() => {
  const q = (a, c, b, t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  const tiers = [
    'M110 22C104 40 86 64 70 90Q84 99 96 92Q110 101 124 92Q136 99 150 90C134 64 116 40 110 22Z',
    'M110 56C100 82 72 112 50 138Q68 149 84 140Q98 151 110 142Q124 151 138 140Q154 149 170 138C148 112 120 82 110 56Z',
    'M110 98C96 134 56 166 28 194Q50 207 70 196Q90 207 110 198Q130 207 150 196Q170 207 192 194C164 166 124 134 110 98Z'
  ];
  const strings = [[[88, 62], [110, 80], [132, 62]], [[66, 114], [110, 142], [154, 114]], [[40, 172], [110, 208], [180, 172]]];
  const cols = [['xLR', 'xHR'], ['xLY', 'xHY'], ['xLG', 'xHG'], ['xLB', 'xHB']];
  let lights = '', n = 0;
  strings.forEach((s) => {
    lights += `<path d="M${s[0][0]} ${s[0][1]}Q${s[1][0]} ${s[1][1]} ${s[2][0]} ${s[2][1]}" fill="none" stroke="#10241a" stroke-width="1" opacity=".75"/>`;
    for (let i = 0; i < 6; i++) {
      const [x, y] = q(s[0], s[1], s[2], (i + .5) / 6), c = cols[n % 4]; n++;
      lights += `<g class="xl xl${n % 3}"><circle cx="${x.toFixed(1)}" cy="${(y + 3).toFixed(1)}" r="8" fill="url(#${c[1]})"/><circle cx="${x.toFixed(1)}" cy="${(y + 3).toFixed(1)}" r="2.7" fill="url(#${c[0]})"/><circle cx="${(x - .8).toFixed(1)}" cy="${(y + 2.2).toFixed(1)}" r=".9" fill="#fff" opacity=".9"/></g>`;
    }
  });
  const bauble = (x, y, r, g) => `<g><line x1="${x}" y1="${y - r - 4}" x2="${x}" y2="${y - r}" stroke="#d9a520" stroke-width=".8"/><rect x="${x - 1.6}" y="${y - r - 2}" width="3.2" height="2.4" rx=".6" fill="#e8b92e"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#${g})"/><ellipse cx="${x - r * .32}" cy="${y - r * .38}" rx="${r * .32}" ry="${r * .2}" fill="#fff" opacity=".85"/></g>`;
  const baubles = [[94, 86, 4.6, 'xBR'], [126, 84, 4.4, 'xBG'], [74, 132, 5.2, 'xBB'], [110, 148, 5.4, 'xBR'], [148, 130, 5, 'xBP'], [52, 188, 5.6, 'xBG'], [92, 202, 5.8, 'xBB'], [132, 200, 5.6, 'xBR'], [172, 187, 5.4, 'xBP']].map((b) => bauble(...b)).join('');
  const snow = [[86, 90, 6, 2.2, -16], [110, 95, 6.5, 2.3, 0], [134, 90, 6, 2.2, 16], [66, 137, 6.5, 2.4, -16], [96, 144, 6.5, 2.4, -3], [124, 144, 6.5, 2.4, 3], [154, 137, 6.5, 2.4, 16], [48, 192, 7, 2.6, -16], [82, 200, 7, 2.6, -5], [138, 200, 7, 2.6, 5], [172, 192, 7, 2.6, 16]]
    .map((e) => `<ellipse cx="${e[0]}" cy="${e[1]}" rx="${e[2]}" ry="${e[3]}" transform="rotate(${e[4]} ${e[0]} ${e[1]})" fill="url(#xSnow)" opacity=".92"/>`).join('');
  const star = (() => { const pts = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 4.8 : 11.5, a = -Math.PI / 2 + i * Math.PI / 5; pts.push((110 + r * Math.cos(a)).toFixed(1) + ',' + (20 + r * Math.sin(a)).toFixed(1)); } return pts.join(' '); })();
  const gift = (x, y, w, h, g, rib) => `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="url(#${g})"/><path d="M${x} ${y}l5-5h${w}l-5 5z" fill="#fff" opacity=".28"/><path d="M${x + w} ${y}l5-5v${h}l-5 5z" fill="#000" opacity=".25"/><rect x="${x + w / 2 - 2.4}" y="${y}" width="4.8" height="${h}" fill="url(#xRib)"/><rect x="${x}" y="${y + h * .38}" width="${w}" height="4" fill="url(#xRib)"/><path d="M${x + w / 2} ${y}c-8-9-13-1-6 1M${x + w / 2} ${y}c8-9 13-1 6 1" fill="none" stroke="#f4c542" stroke-width="2.2" stroke-linecap="round"/></g>`;
  return `<svg viewBox="0 0 220 252" width="220" height="252" aria-hidden="true">
    <ellipse cx="112" cy="240" rx="104" ry="11" fill="url(#xGround)"/>
    <rect x="98" y="196" width="24" height="34" rx="3" fill="url(#xTrunk)"/>
    ${tiers.map((d) => `<path d="${d}" fill="url(#xTier)"/><path d="${d}" fill="url(#xTierShade)"/>`).join('')}
    ${snow}${lights}${baubles}
    <circle cx="110" cy="20" r="26" fill="url(#xHW)" class="xstar"/><polygon points="${star}" fill="url(#xStar)" stroke="#b45309" stroke-width=".6" stroke-linejoin="round"/>
    ${gift(30, 212, 34, 24, 'xGiftR')}${gift(156, 218, 30, 20, 'xGiftB')}${gift(124, 226, 22, 14, 'xGiftG')}
  </svg>`;
})();
const fmtSeasonEnd = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }); } catch { return d; } };
const THEMES = {
  christmas: {
    label: 'Christmas',
    fall: { count: 90 },
    announce: (sn) => `Merry Christmas from ZUPA${sn.couponCode ? ` &nbsp;·&nbsp; Use code <b>${esc(sn.couponCode)}</b> for <b>${sn.couponPercent}% off</b>` : ''}<span class="hide-sm">&nbsp;·&nbsp; Free delivery on orders over <b id="annFree">Le 3,500</b></span>`,
    banner: (sn) => `<section class="season-banner xmas" aria-label="${esc(sn.headline)}">
      <div class="sb-bokeh" aria-hidden="true">${[[8, 22, 70, 'rgba(255,255,255,.55)', 0], [22, 66, 46, 'rgba(255,224,160,.6)', 1.2], [38, 14, 34, 'rgba(255,255,255,.5)', 2.4], [52, 58, 60, 'rgba(190,230,255,.6)', .6], [66, 20, 52, 'rgba(255,200,200,.5)', 1.8], [78, 64, 40, 'rgba(255,255,255,.5)', 3], [90, 30, 64, 'rgba(255,236,170,.55)', .9]].map(([l, t, z, c, d]) => `<i style="left:${l}%;top:${t}%;--s:${z}px;--c:${c};animation-delay:${d}s"></i>`).join('')}</div>
      <div class="sb-layer sb-flakes" style="--k:16" aria-hidden="true"><span class="sb-flake f1">${flakeSVG(120, .5)}</span><span class="sb-flake f2">${flakeSVG(64, .6)}</span><span class="sb-flake f3">${flakeSVG(44, .7)}</span><span class="sb-flake f4">${flakeSVG(30, .75)}</span><span class="sb-flake f5">${flakeSVG(54, .55)}</span></div>
      <div class="sb-inner">
        <span class="sb-kicker">${flakeSVG(14, 1)} Season of giving</span>
        <h2>${esc(sn.headline)}</h2>
        ${sn.subline ? `<p>${esc(sn.subline)}</p>` : ''}
        <div class="sb-cta">
          ${sn.couponCode ? `<span class="sb-code"><small>Use code</small><b>${esc(sn.couponCode)}</b><em>${sn.couponPercent}% off</em></span>` : ''}
          <a class="btn" href="#/shop">Shop the sale</a>
        </div>
        ${sn.end ? `<div class="sb-end">Offer ends ${esc(fmtSeasonEnd(sn.end))}</div>` : ''}
      </div>
      <svg class="sb-hills sb-layer" style="--k:-8" viewBox="0 0 1200 80" preserveAspectRatio="none" aria-hidden="true"><path d="M-20 42C140 8 330 10 500 34S820 58 1010 26S1160 20 1230 32V90H-20Z" fill="url(#xHill2)"/><path d="M-20 60C200 34 390 40 570 54S920 72 1230 44V90H-20Z" fill="url(#xHill1)"/></svg>
      <div class="sb-tree sb-layer" style="--k:30" aria-hidden="true"><div class="sb-tree-in">${TREE_SVG}</div></div>
    </section>`,
    sectionTitle: 'Christmas gift ideas', sectionSub: 'Something special for everyone on your list'
  }
};
function seasonNow() {
  const sn = state.settings && state.settings.season;
  if (!sn || !THEMES[sn.theme]) return null;
  if (state.settings.seasonLive) return sn;
  return (isAdmin() && sn.preview) ? sn : null;   // admins can preview a season before it is live
}
function seasonBanner(cls) {
  const sn = seasonNow(); if (!sn) return '';
  return `<div class="${cls}">${THEMES[sn.theme].banner(sn)}</div>`;
}
function seasonSection() {
  const sn = seasonNow(); if (!sn) return '';
  const T = THEMES[sn.theme], d = dealsList();
  const list = [...d, ...state.products.filter(p => p.featured && !d.includes(p))].slice(0, 8);
  if (!list.length) return '';
  return `<section class="section"><div class="section-head"><div><h2>${T.sectionTitle}</h2><p>${T.sectionSub}</p></div><a class="btn ghost sm" href="#/shop">View all →</a></div><div class="grid">${list.map(pCard).join('')}</div></section>`;
}
let fall = null;
function stopFall() {
  if (!fall) return;
  cancelAnimationFrame(fall.raf); removeEventListener('resize', fall.size); fall.cv.remove(); fall = null;
}
/* Snow with depth: far flakes are small, slow and sharp; near flakes are big, fast and out of focus, and the wind sways them all. */
function startFall(cfg) {
  if (fall || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const cv = document.createElement('canvas'); cv.id = 'fallCanvas'; cv.setAttribute('aria-hidden', 'true'); document.body.appendChild(cv);
  const ctx = cv.getContext('2d'); if (!ctx) { cv.remove(); return; }
  let W = 0, H = 0;
  const size = () => { const dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size(); addEventListener('resize', size);
  const spr = (kind) => {
    const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    if (kind === 'soft') {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.3, 'rgba(255,255,255,.95)'); r.addColorStop(.55, 'rgba(196,222,255,.6)'); r.addColorStop(1, 'rgba(140,184,245,0)');
      g.fillStyle = r; g.fillRect(0, 0, S, S);
    } else {
      g.translate(32, 32); g.strokeStyle = 'rgba(255,255,255,.98)'; g.lineWidth = 2.2; g.lineCap = 'round'; g.shadowColor = 'rgba(96,150,235,.95)'; g.shadowBlur = 6;
      for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -25); g.moveTo(0, -12); g.lineTo(-6, -19); g.moveTo(0, -12); g.lineTo(6, -19); g.stroke(); }
    }
    return c;
  };
  const soft = spr('soft'), crystal = spr('crystal');
  const n = W < 760 ? Math.round(cfg.count * 0.55) : cfg.count;
  const mk = () => { const z = Math.pow(Math.random(), 1.6); return { x: Math.random() * W, y: Math.random() * H, z, sz: 5 + z * 20, v: 0.35 + z * 1.7, ph: Math.random() * 6.28, sw: 0.25 + Math.random() * 0.7, rot: Math.random() * 6.28, rs: (Math.random() - .5) * .03, cr: z > .35 && z < .8 && Math.random() < .35, a: 0.5 + z * 0.4 }; };
  const fl = Array.from({ length: n }, mk).sort((a, b) => a.z - b.z);
  fall = { cv, size, raf: 0 };
  let last = performance.now();
  const tick = (ts) => {
    if (!fall) return;
    const dt = Math.min(3, (ts - last) / 16.7 || 1); last = ts;
    if (!document.hidden) {
      ctx.clearRect(0, 0, W, H);
      const wind = Math.sin(ts * 0.00035) * 0.55 + 0.12;
      for (const f of fl) {
        f.y += f.v * dt; f.ph += 0.014 * dt; f.rot += f.rs * dt;
        f.x += (Math.sin(f.ph) * f.sw * 0.5 + wind * (0.35 + f.z * 1.4)) * dt;
        if (f.y > H + f.sz) { f.y = -f.sz; f.x = Math.random() * W; }
        if (f.x > W + f.sz) f.x = -f.sz; else if (f.x < -f.sz) f.x = W + f.sz;
        const near = f.z > .8;                       // out of focus: bigger, softer, fainter
        ctx.globalAlpha = near ? 0.55 : f.a;
        if (f.cr) { ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); const d = f.sz * 0.9; ctx.drawImage(crystal, -d / 2, -d / 2, d, d); ctx.restore(); }
        else { const d = near ? f.sz * 1.35 : f.sz; ctx.drawImage(soft, f.x - d / 2, f.y - d / 2, d, d); }
      }
      ctx.globalAlpha = 1;
    }
    fall.raf = requestAnimationFrame(tick);
  };
  fall.raf = requestAnimationFrame(tick);
}
/* Garland: a sagging wire with glass bulbs that glow and twinkle. Redrawn to fit the window. */
function drawGarland(g) {
  const W = Math.max(innerWidth, 320), k = W < 760 ? 0.7 : 1, UW = W / k, sw = 130, hex = ['L R', 'L Y', 'L G', 'L B'];
  const col = [['xLR', 'xHR'], ['xLY', 'xHY'], ['xLG', 'xHG'], ['xLB', 'xHB']];
  let wire = '', bulbs = '', n = 0;
  for (let x = -10; x < UW + sw; x += sw) {
    wire += `M${x} 2Q${x + sw / 2} 26 ${x + sw} 2`;
    for (let i = 0; i < 3; i++) {
      const t = (i + .5) / 3, bx = (1 - t) * (1 - t) * x + 2 * (1 - t) * t * (x + sw / 2) + t * t * (x + sw), by = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 26 + t * t * 2;
      const c = col[n % 4]; n++;
      bulbs += `<g class="gb gb${n % 4}" transform="translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${((x + sw / 2 - bx) * .12).toFixed(1)})"><circle cy="11" r="13" fill="url(#${c[1]})"/><rect x="-2.6" y="0" width="5.2" height="5" rx="1" fill="#2a2a2e"/><ellipse cy="10.5" rx="4.6" ry="6.4" fill="url(#${c[0]})"/><ellipse cx="-1.5" cy="8" rx="1.3" ry="2.2" fill="#fff" opacity=".85"/></g>`;
    }
  }
  g.innerHTML = `<svg width="${W}" height="${Math.round(40 * k)}" aria-hidden="true"><g transform="scale(${k})"><path d="${wire}" fill="none" stroke="#1d1d22" stroke-width="1.6"/>${bulbs}</g></svg>`;
}
/* Mouse parallax: the banner layers (tree, snowflakes, hills) shift by different amounts so it feels like depth. */
function bindParallax() {
  if (bindParallax.done || !window.matchMedia || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  bindParallax.done = true;
  let raf = 0, cur = null, ev = null;
  const apply = () => {
    raf = 0; if (!ev) return;
    const t = ev.target && ev.target.closest ? ev.target.closest('.season-banner') : null;
    if (cur && cur !== t) { cur.style.setProperty('--mx', 0); cur.style.setProperty('--my', 0); }
    cur = t; if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', (((ev.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
    t.style.setProperty('--my', (((ev.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
  };
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; ev = e; if (!raf) raf = requestAnimationFrame(apply); }, { passive: true });
}
function applySeason() {
  const sn = seasonNow(), body = document.body, ann = $('.announce');
  if (ann && !ann.dataset.orig) ann.dataset.orig = ann.innerHTML;
  const hdr = $('.header'); let g = $('#garland');
  if (!sn) {
    delete body.dataset.season; stopFall(); if (g) g.remove();
    if (ann && ann.dataset.orig && ann.dataset.on) { ann.innerHTML = ann.dataset.orig; delete ann.dataset.on; }
    return;
  }
  const T = THEMES[sn.theme];
  body.dataset.season = sn.theme;
  if (!$('#seasonDefs')) body.insertAdjacentHTML('beforeend', SEASON_DEFS);
  if (ann) { ann.innerHTML = (state.settings.seasonLive ? '' : '<b class="prev-tag">PREVIEW</b> ') + T.announce(sn); ann.dataset.on = '1'; }
  if (hdr && !g) { g = document.createElement('div'); g.id = 'garland'; g.className = 'garland'; g.setAttribute('aria-hidden', 'true'); hdr.appendChild(g); drawGarland(g); }
  if (!applySeason.rs) { applySeason.rs = 1; let tm = 0; addEventListener('resize', () => { clearTimeout(tm); tm = setTimeout(() => { const gg = $('#garland'); if (gg) drawGarland(gg); }, 200); }); }
  bindParallax();
  if (T.fall) startFall(T.fall);
}

function openFeedback() {
  let kind = 'idea';
  const m = openModal(`
    <div class="modal-head"><h3>Tell us what you think</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <p style="margin-top:0;color:var(--muted);font-size:14px">ZUPA is in beta. Your feedback shapes the store. Thank you!</p>
      <div class="fb-kinds">${Object.entries(FB_KIND).map(([k, v]) => `<button type="button" class="fb-kind ${k === kind ? 'on' : ''}" data-k="${k}">${v}</button>`).join('')}</div>
      <div class="field"><label>Your message *</label><textarea id="fbMsg" rows="4" maxlength="1500" placeholder="What happened, or what would you like to see?"></textarea></div>
      <div class="field"><label>How can we reach you? (optional)</label><input id="fbContact" maxlength="120" placeholder="Phone or email" value="${esc(state.user && state.user.email && !/@zupa\.sl$/i.test(state.user.email) ? state.user.email : '')}"></div>
      <div id="fbErr"></div>
      <button class="btn block" id="fbGo">Send feedback</button>
    </div>`);
  $$('.fb-kind', m).forEach(b => b.addEventListener('click', () => { kind = b.dataset.k; $$('.fb-kind', m).forEach(x => x.classList.toggle('on', x === b)); }));
  $('#fbGo', m).addEventListener('click', async () => {
    const btn = $('#fbGo', m); btn.disabled = true;
    try {
      await api('/api/feedback', { method: 'POST', body: { kind, message: $('#fbMsg', m).value, contact: $('#fbContact', m).value, page: location.hash || '#/', device: `${innerWidth}x${innerHeight} · ${navigator.userAgent.slice(0, 100)}` } });
      closeModal(); toast('Thank you! Feedback sent 💛');
    } catch (e) { $('#fbErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; btn.disabled = false; }
  });
}

/* ---------- notifications (bell) ---------- */
let notifCache = { unread: 0, items: [] }, notifTimer = null;
async function loadNotifs() {
  if (!state.user || isAdmin()) return;
  try {
    notifCache = await api('/api/notifications');
    popNew(notifCache.items.filter(n => !n.readAt));
    const bb = $('#bellBadge'); if (bb) { bb.hidden = !notifCache.unread; bb.textContent = notifCache.unread; }
  } catch { /* offline or signed out: keep the old badge */ }
  if (!notifTimer) notifTimer = setInterval(() => { if (document.visibilityState === 'visible') loadNotifs(); }, 20000);
  if (!window._notifEv) { window._notifEv = 1; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadNotifs(); }); window.addEventListener('focus', loadNotifs); }
}
/* pop-up for brand-new notifications: in-page banner + system notification when allowed */
let seenNotifs = null;
function notifKey() { return 'zupa_seen_' + (state.user ? state.user.id : ''); }
function popNew(unread) {
  const ids = unread.map(n => n.id);
  if (seenNotifs === null) { try { seenNotifs = new Set(JSON.parse(localStorage.getItem(notifKey()) || '[]')); } catch { seenNotifs = new Set(); } }
  const fresh = unread.filter(n => !seenNotifs.has(n.id));
  ids.forEach(i => seenNotifs.add(i));
  try { localStorage.setItem(notifKey(), JSON.stringify([...seenNotifs].slice(-80))); } catch { /* ignore */ }
  fresh.slice(0, 2).forEach((n, i) => setTimeout(() => {
    const d = document.createElement('div'); d.className = 'n-pop';
    d.innerHTML = `<span class="n-ico">${n.type === 'deal' ? '🏷️' : '📦'}</span><span><b>${esc(n.title)}</b><small>${esc(n.body)}</small></span>`;
    d.addEventListener('click', () => { d.remove(); if (n.link) go(n.link); else openNotifs(); });
    document.body.appendChild(d); setTimeout(() => d.remove(), 9000);
    try { if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') new Notification(n.title, { body: n.body, icon: '/logo.png' }); } catch { /* ignore */ }
  }, i * 600));
  if ('Notification' in window && Notification.permission === 'default' && !window._askedNotif) {
    window._askedNotif = 1;
    document.addEventListener('click', () => { try { Notification.requestPermission(); } catch { /* ignore */ } }, { once: true });
  }
}
function ago(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
async function openNotifs() {
  await loadNotifs();
  const items = notifCache.items;
  const m = openModal(`
    <div class="modal-head"><h3>Notifications</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      ${items.length ? `<div style="text-align:right;margin-bottom:8px"><button class="btn ghost sm" id="nAll">Mark all as read</button></div>` : ''}
      ${items.length ? items.map(n => `<button class="n-item ${n.readAt ? '' : 'unread'}" data-n="${esc(n.id)}" data-link="${esc(n.link || '')}">
        <span class="n-ico">${n.type === 'deal' ? '🏷️' : '📦'}</span>
        <span><b>${esc(n.title)}</b><span class="n-body">${esc(n.body)}</span><small>${ago(n.createdAt)}</small></span></button>`).join('')
        : '<div class="empty-state" style="padding:24px 0"><div class="big">🔔</div><h3>Nothing new</h3><p>Order updates and deals on products you like will show up here.</p></div>'}
    </div>`);
  $$('[data-n]', m).forEach(b => b.addEventListener('click', async () => {
    try { await api('/api/notifications/read', { method: 'POST', body: { id: b.dataset.n } }); } catch { /* still go */ }
    closeModal(); loadNotifs(); if (b.dataset.link) go(b.dataset.link);
  }));
  const all = $('#nAll', m);
  if (all) all.addEventListener('click', async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); closeModal(); loadNotifs(); });
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#bellBtn')) openNotifs(); });

/* ---------- cart helpers ---------- */
const SIZE_NAMES = { XS: 'Extra small', S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large', XXL: '2X large', XXXL: '3X large' };
const sizeName = (z) => SIZE_NAMES[z] || (/^\d+(\.\d+)?$/.test(z) ? 'Size ' + z : z);
const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const unitOf = (x) => (x && x.unit) || '';
// "Bundle of 100" / "1 bundle = 100 pieces" for products sold in bundles, packs, cartons...
const unitNote = (x) => unitOf(x) ? `${cap1(x.unit)} of ${x.unitQty || 1}` : '';
const unitCount = (x, n) => unitOf(x) ? `${n} ${x.unit}${n === 1 || x.unit === 'dozen' ? '' : 's'}` : String(n);
// Delivery areas (each with its own fee). Older servers only have one flat fee, so fall back to that.
const zonesOf = () => (state.settings.deliveryZones && state.settings.deliveryZones.length) ? state.settings.deliveryZones
  : [{ name: 'Freetown', feeUSD: state.settings.shippingFeeUSD, freeOverUSD: state.settings.freeShippingOverUSD }];
// Free delivery is one store-wide rule: at or above the threshold the order ships free everywhere (no area needed).
const freeOverUSD = () => state.settings.freeShippingOverUSD || 0;
const isFreeShip = (afterDiscountUSD) => freeOverUSD() > 0 && afterDiscountUSD >= freeOverUSD();
const shipFor = (zone, afterDiscountUSD) => (isFreeShip(afterDiscountUSD) ? 0 : zone.feeUSD);
const hasSizes = (p) => !!(p && Array.isArray(p.sizes) && p.sizes.length);
const lineKey = (i) => i.id + (i.size ? '|' + i.size : '');
const sizeChips = (p, selected) => `<div class="sizes" role="group" aria-label="Choose a size">${p.sizes.map(z => `<button type="button" class="size-chip ${z === selected ? 'on' : ''}" data-size="${esc(z)}" title="${esc(sizeName(z))}" aria-label="${esc(sizeName(z))}">${esc(z)}</button>`).join('')}</div>`;
function addToCart(id, qty = 1, size = '') {
  if (isAdmin()) { toast('Admin accounts cannot place orders.', 'warn'); return false; }
  const p = state.products.find(x => x.id === id);
  const max = p ? Math.max(p.stock, 0) : 99;
  if (max <= 0) { toast('Sorry, this item is out of stock.', 'err'); return false; }
  if (hasSizes(p) && !p.sizes.includes(size)) { toast('Please choose a size first.', 'warn'); return false; }
  if (!hasSizes(p)) size = '';
  const cart = store.cart;
  const it = cart.find(x => x.id === id && (x.size || '') === size);
  const inCart = cart.filter(x => x.id === id).reduce((n, x) => n + x.qty, 0);
  if (inCart + qty > max) { toast(`Only ${max} available.`, 'warn'); qty = Math.max(max - inCart, 0); if (!qty) return false; }
  if (it) it.qty += qty;
  else cart.push(size ? { id, size, qty } : { id, qty });
  store.cart = cart;
  toast('Added to cart 🛒');
  return true;
}
function setQty(key, qty) {
  let cart = store.cart;
  const it = cart.find(x => lineKey(x) === key);
  if (!it) return;
  if (qty <= 0) cart = cart.filter(x => lineKey(x) !== key);
  else it.qty = qty;
  store.cart = cart;
}
function toggleWish(id) {
  if (isAdmin()) { toast('Admin accounts do not have a wishlist.', 'warn'); return; }
  let w = store.wishlist;
  if (w.includes(id)) { w = w.filter(x => x !== id); toast('Removed from wishlist'); }
  else { w.push(id); toast('Saved to wishlist ♥'); }
  store.wishlist = w;
}
function requireUser(next) {
  if (state.user) return true;
  toast('Please sign in to continue.', 'warn');
  go('#/login' + (next ? '?next=' + encodeURIComponent(next) : ''));
  return false;
}

/* ---------- product card component ---------- */
function pCard(p) {
  const wished = store.wishlist.includes(p.id);
  const out = p.stock <= 0;
  const isNew = (Date.now() - new Date(p.createdAt)) / 86400000 < 14;
  return `
  <article class="p-card">
    <div class="img-wrap">
      <div class="flags">${p.featured ? '<span class="flag">★ Featured</span>' : ''}${isNew ? '<span class="flag new">New</span>' : ''}${out ? '<span class="flag off">Sold out</span>' : ''}</div>
      <button class="wish-btn ${wished ? 'on' : ''}" data-wish="${esc(p.id)}" title="Wishlist">${wished ? '♥' : '♡'}</button>
      <a href="#/product/${esc(p.id)}"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"></a>
    </div>
    <div class="body">
      <span class="cat">${esc(p.category)}</span>
      <h3><a href="#/product/${esc(p.id)}">${esc(p.name)}</a></h3>
      <div class="rate">${stars(p.rating)} <span>${p.rating ? p.rating.toFixed(1) : 'New'}${p.reviewCount ? ' (' + p.reviewCount + ')' : ''}</span></div>
      ${unitOf(p) ? `<div class="unit-tag">📦 ${esc(unitNote(p))}</div>` : ''}
      <div class="price-row">
        <div class="price">${priceHtml(p)}${unitOf(p) ? `<small class="per">per ${esc(p.unit)}</small>` : ''}</div>
        <button class="add-btn" data-add="${esc(p.id)}" ${out ? 'disabled' : ''} title="${hasSizes(p) ? 'Choose size' : 'Add to cart'}">+</button>
      </div>
      ${out ? '<div class="stock-out">Out of stock</div>' : p.stock <= 5 ? '<div class="stock-low">Only a few left</div>' : ''}
    </div>
  </article>`;
}
function bindCards(root) {
  $$('[data-add]', root).forEach(b => b.addEventListener('click', () => {
    const p = state.products.find(x => x.id === b.dataset.add);
    if (hasSizes(p)) { toast('Choose your size on the product page.', 'warn'); go('#/product/' + p.id); return; }
    addToCart(b.dataset.add, 1);
  }));
  $$('[data-wish]', root).forEach(b => b.addEventListener('click', () => {
    toggleWish(b.dataset.wish);
    b.classList.toggle('on', store.wishlist.includes(b.dataset.wish));
    b.textContent = store.wishlist.includes(b.dataset.wish) ? '♥' : '♡';
  }));
}

/* ==================== PAGES ==================== */

/* ---------- phone layout: category tabs, icon grid, deal strip (shown only on small screens) ---------- */
const catImage = (c) => { const p = (state.products || []).find(x => x.category === c && x.image); return p ? p.image : ''; };
const dealsList = () => (state.products || []).filter(p => p.wasPriceUSD > p.priceUSD && p.stock > 0)
  .sort((a, b) => (b.wasPriceUSD - b.priceUSD) / b.wasPriceUSD - (a.wasPriceUSD - a.priceUSD) / a.wasPriceUSD);
function mTabs(active, allHref) {
  const cats = state.settings.categories || [];
  return `<div class="m-tabs" id="mTabs"><a class="${active ? '' : 'on'}" href="${allHref}">All</a>${cats.map(c => `<a class="${active === c ? 'on' : ''}" href="#/shop?category=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>`;
}
function mTile(p) {
  const pct = p.wasPriceUSD > p.priceUSD ? Math.round(((p.wasPriceUSD - p.priceUSD) / p.wasPriceUSD) * 100) : 0;
  return `<a class="m-tile" href="#/product/${esc(p.id)}"><div class="im"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"></div>
    <div class="pr">${money(p.priceUSD)}</div>${pct ? `<div class="chip">${pct}% OFF</div>` : `<div class="sub">${p.rating ? '★ ' + p.rating.toFixed(1) : 'New'}</div>`}</a>`;
}
function mobileHome() {
  const cats = state.settings.categories || [];
  const deals = dealsList();
  const strip = (deals.length ? deals : [...state.products].filter(p => p.featured || p.rating).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 10)).slice(0, 10);
  return `<div class="m-only">
    ${mTabs('', '#/')}
    ${seasonBanner('season-m')}
    <a class="m-banner" href="#/shop"><div><b>Free delivery</b><span>on orders over ${money(freeOverUSD())}</span></div><em>Shop now ›</em></a>
    ${cats.length ? `<div class="m-cats">${cats.map(c => { const im = catImage(c); return `<a href="#/shop?category=${encodeURIComponent(c)}"><span class="ci">${im ? `<img src="${esc(im)}" alt="" loading="lazy">` : '🛍️'}</span><span class="cn">${esc(c)}</span></a>`; }).join('')}</div>` : ''}
    ${strip.length ? `<section class="m-deals"><div class="m-head"><h2>${deals.length ? '🔥 Super Deals' : '⭐ Top picks'}</h2>${deals.length ? '<a href="#/deals">See all ›</a>' : ''}</div><div class="m-strip">${strip.map(mTile).join('')}</div></section>` : ''}
  </div>`;
}
async function renderCategories(app) {
  await refreshProducts();
  const cats = state.settings.categories || [];
  const counts = {}; state.products.forEach(p => { counts[p.category] = (counts[p.category] || 0) + 1; });
  app.innerHTML = `<div class="container page"><div class="section-head"><div><h2>Categories</h2><p>Find what you need, fast</p></div></div>
    <div class="m-catgrid">${cats.map(c => { const im = catImage(c); return `<a href="#/shop?category=${encodeURIComponent(c)}"><span class="ci">${im ? `<img src="${esc(im)}" alt="" loading="lazy">` : '🛍️'}</span><b>${esc(c)}</b><small>${counts[c] || 0} item${counts[c] === 1 ? '' : 's'}</small></a>`; }).join('')}</div></div>`;
  guardImages(app);
}
async function renderDeals(app) {
  await refreshProducts();
  const deals = dealsList();
  if (!deals.length) { go('#/shop'); return; }   // no price drops: nothing to show here
  const more = state.products.filter(p => !deals.includes(p));
  app.innerHTML = `<div class="container page"><div class="section-head"><div><h2>🔥 Super Deals</h2><p>${deals.length ? 'Prices just dropped' : 'No markdowns right now. Check back soon!'}</p></div></div>
    ${deals.length ? `<div class="grid">${deals.map(pCard).join('')}</div>` : ''}
    <div class="section-head" style="margin-top:28px"><div><h2>More to love</h2></div></div><div class="grid">${more.map(pCard).join('')}</div></div>`;
  bindCards(app); guardImages(app);
}

/* ----- Home ----- */
async function renderHome(app) {
  await refreshProducts();
  const all = state.products;
  const featured = all.filter(p => p.featured).slice(0, 8);
  const fresh = [...all].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 4);
  const cats = state.settings.categories;
  app.innerHTML = `
  ${mobileHome()}
  ${seasonBanner('season-d')}
  <section class="hero">
    <div class="hero-inner">
      <div>
        <span class="hero-kicker">🇸🇱 Your everyday shopping destination</span>
        <h1>Everything you love,<br><em>delivered to your door.</em></h1>
        <p>Electronics, fashion, local flavours and handcrafted goods — pay securely, with every price in <b>Leones (Le)</b>.</p>
        <div class="hero-cta">
          ${isAdmin() ? '' : `<a class="btn lg" href="#/shop">Shop now →</a>
          <a class="btn gold lg" href="#/orders">Track my order</a>`}
        </div>
        <div class="hero-stats">
          <div class="hero-stat"><b>12+</b><span>quality products</span></div>
          <div class="hero-stat"><b>Verified</b><span>every payment checked</span></div>
          <div class="hero-stat"><b>Le</b><span>prices in Leones</span></div>
        </div>
      </div>
      <div class="hero-art">
        <div class="hero-card">
          <h4>Choose how you pay</h4>
          <div class="pay-row"><span>📱 Mobile money</span></div>
        </div>
        <div class="hero-float a">📦 Order #ZP-5T3W7 shipped<small>Track it in My Orders</small></div>
        <div class="hero-float b">✅ Payment verified<small>Mobile money · Le 7,917.75</small></div>
      </div>
    </div>
  </section>

  <div class="container">
    ${seasonSection()}
    <div class="why-strip">
      <div class="why-card"><div class="ico">🔒</div><b>Secure payments</b><span>Pay with mobile money. Every payment is verified before we ship.</span></div>
      <div class="why-card"><div class="ico">🚚</div><b>Fast delivery</b><span>${state.settings.freeShippingOverUSD > 0 ? `Free delivery in ${esc(zonesOf()[0].name)} on orders over ${money(state.settings.freeShippingOverUSD)}.` : 'Delivery across Sierra Leone.'}</span></div>
      <div class="why-card"><div class="ico">💱</div><b>Prices in Leones</b><span>Every price is in Le, so there is nothing to convert.</span></div>
      <div class="why-card"><div class="ico">🤝</div><b>Local support</b><span>Real people in Freetown, ready to help with your order.</span></div>
    </div>

    <section class="section cat-section">
      <div class="section-head"><div><h2>Shop by category</h2><p>Find what you need, fast</p></div></div>
      <div class="cat-chips">${cats.map(c => `<a class="cat-chip" href="#/shop?category=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>
    </section>

    <section class="section">
      <div class="section-head"><div><h2>★ Featured picks</h2><p>Customer favourites this week</p></div><a class="btn ghost sm" href="#/shop">View all →</a></div>
      <div class="grid">${featured.map(pCard).join('')}</div>
    </section>

    <section class="section">
      <div class="section-head"><div><h2>Just arrived</h2><p>Fresh stock on the shelves</p></div></div>
      <div class="grid">${fresh.map(pCard).join('')}</div>
    </section>
  </div>`;
  bindCards(app);
  guardImages(app);
}

/* ----- Shop ----- */
const shopState = { q: '', category: '', sort: 'featured', max: 400 };
function shopHash() {
  const p = new URLSearchParams();
  if (shopState.q) p.set('q', shopState.q);
  if (shopState.category) p.set('category', shopState.category);
  if (shopState.sort && shopState.sort !== 'featured') p.set('sort', shopState.sort);
  if (shopState.max && shopState.max < 400) p.set('max', shopState.max);
  const s = p.toString();
  return '#/shop' + (s ? '?' + s : '');
}
async function renderShop(app, params) {
  shopState.q = params.get('q') || '';
  shopState.category = params.get('category') || '';
  shopState.sort = params.get('sort') || 'featured';
  shopState.max = params.get('max') ? parseInt(params.get('max'), 10) : 400;
  $('#searchInput').value = shopState.q;

  const qs = new URLSearchParams();
  if (shopState.q) qs.set('search', shopState.q);
  if (shopState.category) qs.set('category', shopState.category);
  qs.set('sort', shopState.sort);
  if (shopState.max < 400) qs.set('max', shopState.max);
  const [list, all] = await Promise.all([api('/api/products?' + qs.toString()), api('/api/products')]);
  const counts = {};
  all.forEach(p => { counts[p.category] = (counts[p.category] || 0) + 1; });

  app.innerHTML = `
  <div class="m-only">${mTabs(shopState.category, '#/shop')}</div>
  <div class="container page">
    <div class="crumb"><a href="#/">Home</a> / Shop${shopState.category ? ' / ' + esc(shopState.category) : ''}${shopState.q ? ' / “' + esc(shopState.q) + '”' : ''}</div>
    <div class="shop-layout">
      <aside class="filters">
        <h4>Categories</h4>
        <div class="filter-list">
          <button data-cat="" class="${!shopState.category ? 'on' : ''}">All products <span>${all.length}</span></button>
          ${state.settings.categories.map(c => `<button data-cat="${esc(c)}" class="${shopState.category === c ? 'on' : ''}">${esc(c)} <span>${counts[c] || 0}</span></button>`).join('')}
        </div>
        <h4>Max price (Le)</h4>
        <input type="range" class="range-input" id="priceRange" min="5" max="400" step="5" value="${shopState.max}">
        <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-top:4px">
          <span>${money(5)}</span><b id="priceLabel" style="color:var(--brand-d)">${shopState.max >= 400 ? 'Any' : money(shopState.max)}</b>
        </div>
        <h4>Refine</h4>
        <button class="btn ghost sm block" id="clearFilters">Clear all filters</button>
      </aside>
      <div>
        <div class="toolbar">
          <span class="count"><b>${list.length}</b> product${list.length === 1 ? '' : 's'} found</span>
          <select id="sortSel">
            <option value="featured" ${shopState.sort === 'featured' ? 'selected' : ''}>Featured</option>
            <option value="newest" ${shopState.sort === 'newest' ? 'selected' : ''}>Newest</option>
            <option value="price-asc" ${shopState.sort === 'price-asc' ? 'selected' : ''}>Price: low → high</option>
            <option value="price-desc" ${shopState.sort === 'price-desc' ? 'selected' : ''}>Price: high → low</option>
            <option value="rating" ${shopState.sort === 'rating' ? 'selected' : ''}>Top rated</option>
          </select>
        </div>
        ${list.length ? `<div class="grid">${list.map(pCard).join('')}</div>`
      : `<div class="empty-state"><div class="big">🔍</div><h3>No products match</h3><p>Try a different search or clear your filters.</p><button class="btn" id="clearFilters2">Clear filters</button></div>`}
      </div>
    </div>
  </div>`;

  $$('[data-cat]', app).forEach(b => b.addEventListener('click', () => { shopState.category = b.dataset.cat; go(shopHash()); }));
  $('#sortSel', app).addEventListener('change', (e) => { shopState.sort = e.target.value; go(shopHash()); });
  const range = $('#priceRange', app);
  if (range) {
    range.addEventListener('input', () => {
      const v = parseInt(range.value, 10);
      $('#priceLabel', app).textContent = v >= 400 ? 'Any' : money(v);
    });
    range.addEventListener('change', () => { shopState.max = parseInt(range.value, 10); go(shopHash()); });
  }
  const clear = () => { shopState.q = ''; shopState.category = ''; shopState.sort = 'featured'; shopState.max = 400; go(shopHash()); };
  if ($('#clearFilters', app)) $('#clearFilters', app).addEventListener('click', clear);
  if ($('#clearFilters2', app)) $('#clearFilters2', app).addEventListener('click', clear);
  bindCards(app);
  guardImages(app);
}

/* ----- Product detail ----- */
async function renderProduct(app, id) {
  let p;
  try { p = await api('/api/products/' + encodeURIComponent(id)); }
  catch (e) {
    app.innerHTML = `<div class="container page"><div class="empty-state"><div class="big">😕</div><h3>Product not found</h3><p>${esc(e.message)}</p><a class="btn" href="#/shop">Back to shop</a></div></div>`;
    return;
  }
  const wished = store.wishlist.includes(p.id);
  const out = p.stock <= 0;
  const canReview = state.user && !p.reviews.some(r => r.userId === state.user.id);
  app.innerHTML = `
  <div class="container page">
    <div class="crumb"><a href="#/">Home</a> / <a href="#/shop">Shop</a> / <a href="#/shop?category=${encodeURIComponent(p.category)}">${esc(p.category)}</a> / ${esc(p.name)}</div>
    <div class="pd">
      <div class="pd-media">
        <div class="pd-img"><img id="pdMain" src="${esc(p.image)}" alt="${esc(p.name)}"></div>
        ${(p.gallery || []).length ? `<div class="pd-thumbs" id="pdThumbs">${[p.image, ...p.gallery].map((src, i) => `<button type="button" class="pd-thumb ${i === 0 ? 'on' : ''}" data-src="${esc(src)}" aria-label="Photo ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      </div>
      <div class="pd-info">
        <span class="cat">${esc(p.category)}</span>
        <h1>${esc(p.name)}</h1>
        <div class="pd-rate">${stars(p.rating)} <b>${p.rating ? p.rating.toFixed(1) : 'No rating'}</b> · ${p.reviewCount} review${p.reviewCount === 1 ? '' : 's'}</div>
        <div class="pd-price">${priceHtml(p)}${unitOf(p) ? ` <small class="per">per ${esc(p.unit)}</small>` : ''}</div>
        ${unitOf(p) ? `<div class="unit-box">📦 <b>Sold per ${esc(p.unit)}</b> · 1 ${esc(p.unit)} = ${p.unitQty || 1} pieces. You are buying the whole ${esc(p.unit)}, not single pieces.</div>` : ''}
        <div style="font-size:13px;color:var(--muted)">Incl. all taxes${state.settings.freeShippingOverUSD > 0 ? ` · Free delivery on orders of ${money(state.settings.freeShippingOverUSD)} or more` : ''}</div>
        <p class="pd-desc">${esc(p.description)}</p>
        <div class="pd-meta">
          <span>Availability: <b>${out ? '<span style="color:var(--red)">Out of stock</span>' : p.stock <= 5 ? '<span style="color:var(--amber)">Only a few left</span>' : '<span style="color:var(--ok-d)">In stock</span>'}</b></span>
          <span>SKU: <b>${esc(p.id.toUpperCase())}</b></span>
        </div>
        ${hasSizes(p) && !out ? `<div class="size-block"><div class="size-label">Size: <b id="sizeLbl">Select a size</b></div><div id="pdSizes">${sizeChips(p, '')}</div></div>` : ''}
        <div class="qty-row">
          <div class="qty-box">
            <button id="qMinus">−</button><input id="qInput" value="1" inputmode="numeric"><button id="qPlus">+</button>
          </div>
          <span style="font-size:13.5px;color:var(--muted)">Subtotal: <b id="qTotal" style="color:var(--brand-d)">${money(p.priceUSD)}</b></span>
        </div>
        <div class="pd-actions">
          <button class="btn lg" id="addBtn" ${out ? 'disabled' : ''}>🛒 ${out ? 'Out of stock' : 'Add to cart'}</button>
          <button class="btn outline lg" id="wishBtn">${wished ? '♥ In wishlist' : '♡ Wishlist'}</button>
        </div>
      </div>
    </div>

    <div class="reviews-wrap section">
      <div>
        <div class="section-head"><div><h2>Customer reviews</h2><p>${p.reviewCount ? 'What buyers are saying' : 'Be the first to review'}</p></div></div>
        ${p.reviews.length ? p.reviews.map(r => `
          <div class="review">
            <div class="review-head"><b>${esc(r.userName)} ${r.userId === (state.user && state.user.id) ? '(you)' : ''}</b><time>${fmtDay(r.createdAt)}</time></div>
            ${stars(r.rating)}
            <p style="margin-top:6px">${esc(r.comment)}</p>
          </div>`).join('')
      : '<div class="empty-state" style="padding:40px 20px"><div class="big">💬</div><h3>No reviews yet</h3><p>Share your thoughts and help other shoppers.</p></div>'}
      </div>
      <div class="review-form">
        <h3>Write a review</h3>
        ${canReview ? `
          <div class="rate-picker" id="ratePicker">
            ${[1, 2, 3, 4, 5].map(i => `<span data-r="${i}">★</span>`).join('')}
          </div>
          <div class="field"><textarea id="revComment" placeholder="What did you like or dislike?"></textarea></div>
          <div id="revErr"></div>
          <button class="btn block" id="revSubmit">Submit review</button>`
      : state.user ? '<p style="color:var(--muted);font-size:14.5px">You have already reviewed this product. Thank you! 🙏</p>'
        : '<p style="color:var(--muted);font-size:14.5px;margin-bottom:12px">Sign in to leave a review.</p><a class="btn block" href="#/login">Sign in</a>'}
      </div>
    </div>

    ${p.related.length ? `
    <section class="section">
      <div class="section-head"><div><h2>You may also like</h2></div></div>
      <div class="grid" id="relGrid">${p.related.map(r => `
        <article class="p-card">
          <div class="img-wrap"><a href="#/product/${esc(r.id)}"><img src="${esc(r.image)}" alt="${esc(r.name)}" loading="lazy"></a></div>
          <div class="body">
            <span class="cat">${esc(r.category)}</span>
            <h3><a href="#/product/${esc(r.id)}">${esc(r.name)}</a></h3>
            <div class="price-row"><div class="price">${money(r.priceUSD)}</div>
            <button class="add-btn" data-add="${esc(r.id)}">+</button></div>
          </div>
        </article>`).join('')}</div>
    </section>` : ''}
  </div>`;

  // qty controls
  const qi = $('#qInput', app);
  const updTotal = () => {
    let v = parseInt(qi.value, 10) || 1;
    v = Math.max(1, Math.min(v, Math.max(p.stock, 1)));
    qi.value = v;
    $('#qTotal', app).textContent = money(round2(p.priceUSD * v));
  };
  $('#qMinus', app).addEventListener('click', () => { qi.value = Math.max(1, (parseInt(qi.value, 10) || 1) - 1); updTotal(); });
  $('#qPlus', app).addEventListener('click', () => { qi.value = (parseInt(qi.value, 10) || 1) + 1; updTotal(); });
  qi.addEventListener('change', updTotal);
  $$('#pdThumbs .pd-thumb', app).forEach(t => t.addEventListener('click', () => {
    $('#pdMain', app).src = t.dataset.src;
    $$('#pdThumbs .pd-thumb', app).forEach(x => x.classList.toggle('on', x === t));
  }));
  let pickedSize = '';
  $$('#pdSizes .size-chip', app).forEach(ch => ch.addEventListener('click', () => {
    pickedSize = ch.dataset.size;
    $$('#pdSizes .size-chip', app).forEach(x => x.classList.toggle('on', x === ch));
    $('#sizeLbl', app).textContent = sizeName(pickedSize) + ' (' + pickedSize + ')';
    $('#pdSizes .sizes', app).classList.remove('need');
  }));
  $('#addBtn', app).addEventListener('click', () => {
    if (hasSizes(p) && !pickedSize) {
      const row = $('#pdSizes .sizes', app); toast('Please choose a size first.', 'warn');
      if (row) { row.classList.remove('need'); void row.offsetWidth; row.classList.add('need'); }
      return;
    }
    addToCart(p.id, parseInt(qi.value, 10) || 1, pickedSize);
  });
  $('#wishBtn', app).addEventListener('click', () => {
    toggleWish(p.id);
    $('#wishBtn', app).textContent = store.wishlist.includes(p.id) ? '♥ In wishlist' : '♡ Wishlist';
  });

  // review form
  let rating = 0;
  const picker = $('#ratePicker', app);
  if (picker) {
    $$('span', picker).forEach(s => {
      s.addEventListener('click', () => {
        rating = parseInt(s.dataset.r, 10);
        $$('span', picker).forEach(x => x.classList.toggle('on', parseInt(x.dataset.r, 10) <= rating));
      });
      s.addEventListener('mouseenter', () => {
        $$('span', picker).forEach(x => x.classList.toggle('on', parseInt(x.dataset.r, 10) <= parseInt(s.dataset.r, 10)));
      });
      s.addEventListener('mouseleave', () => {
        $$('span', picker).forEach(x => x.classList.toggle('on', parseInt(x.dataset.r, 10) <= rating));
      });
    });
    $('#revSubmit', app).addEventListener('click', async () => {
      const btn = $('#revSubmit', app);
      if (!rating) { $('#revErr', app).innerHTML = '<div class="error-text">Please pick a star rating.</div>'; return; }
      btn.disabled = true; btn.textContent = 'Submitting…';
      try {
        await api('/api/products/' + p.id + '/reviews', { method: 'POST', body: { rating, comment: $('#revComment', app).value } });
        toast('Review posted — thank you!');
        renderProduct(app, id);
      } catch (e) {
        toast(e.message, 'err'); btn.disabled = false; btn.textContent = 'Submit review';
      }
    });
  }
  bindCards(app);
  guardImages(app);
}

/* ----- Cart ----- */
function cartRows() {
  return store.cart.map(item => ({ ...item, p: state.products.find(x => x.id === item.id) })).filter(x => x.p);
}
function renderCart(app) {
  const rows = cartRows();
  const subtotal = round2(rows.reduce((s, r) => s + r.p.priceUSD * r.qty, 0));
  if (!rows.length) {
    app.innerHTML = `<div class="container page"><div class="empty-state"><div class="big">🛒</div><h3>Your cart is empty</h3><p>Browse the shop and add something you love.</p><a class="btn" href="#/shop">Start shopping</a></div></div>`;
    return;
  }
  app.innerHTML = `
  <div class="container page">
    <h1 class="page-title">Shopping cart</h1>
    <p class="page-sub">${cartCount()} item${cartCount() === 1 ? '' : 's'} · prices shown in Leones (Le)</p>
    <div class="checkout-layout">
      <div>
        <table class="cart-table">
          <thead><tr><th>Product</th><th>Price</th><th>Qty</th><th>Total</th><th></th></tr></thead>
          <tbody>
            ${rows.map(r => `
            <tr>
              <td><div class="cart-item">
                <a href="#/product/${esc(r.p.id)}"><img src="${esc(r.p.image)}" alt=""></a>
                <div><b><a href="#/product/${esc(r.p.id)}">${esc(r.p.name)}</a></b><span>${esc(r.p.category)}</span>
                  ${unitOf(r.p) ? `<span class="cart-size">📦 ${esc(unitNote(r.p))}</span>` : ''}
                  ${hasSizes(r.p) ? (r.size ? `<span class="cart-size">Size: <b>${esc(r.size)}</b> · ${esc(sizeName(r.size))}</span>` : `<select class="cart-size-pick" data-setsize="${esc(lineKey(r))}"><option value="">Choose size…</option>${r.p.sizes.map(z => `<option value="${esc(z)}">${esc(z)} · ${esc(sizeName(z))}</option>`).join('')}</select>`) : ''}</div>
              </div></td>
              <td>${money(r.p.priceUSD)}</td>
              <td><div class="qty-box" style="height:38px">
                <button style="height:38px;width:34px" data-dec="${esc(lineKey(r))}">−</button>
                <input style="height:38px;width:44px" value="${r.qty}" data-qty="${esc(lineKey(r))}">
                <button style="height:38px;width:34px" data-inc="${esc(lineKey(r))}">+</button>
              </div></td>
              <td><b>${money(round2(r.p.priceUSD * r.qty))}</b></td>
              <td><button class="trash-btn" data-del="${esc(lineKey(r))}" title="Remove from cart" aria-label="Remove ${esc(r.p.name)} from cart"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg></button></td>
            </tr>`).join('')}
          </tbody>
        </table>
        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn ghost" href="#/shop">← Continue shopping</a>
          ${store.wishlist.length ? '<a class="btn ghost" href="#/wishlist">♥ View wishlist</a>' : ''}
        </div>
      </div>
      <div class="panel summary">
        <h2>Order summary</h2>
        <div class="sum-row"><span>Subtotal</span><b>${money(subtotal)}</b></div>
        ${isFreeShip(subtotal)
          ? `<div class="sum-row"><span>Delivery</span><b class="free">FREE</b></div>
        <div class="sum-row" style="font-size:13px;color:var(--muted)"><span>&nbsp;</span><span>You unlocked free delivery 🎉</span></div>
        <div class="sum-row total"><span>Estimated total</span><span>${money(subtotal)}</span></div>`
        : zonesOf().length > 1
          ? `<div class="sum-row"><span>Delivery</span><span>Chosen at checkout</span></div>
        <div class="sum-row" style="font-size:13px;color:var(--muted)"><span>&nbsp;</span><span>from ${money(Math.min(...zonesOf().map(z => z.feeUSD)))}${freeOverUSD() > 0 ? ` · free over ${money(freeOverUSD())}` : ''}</span></div>
        <div class="sum-row total"><span>Subtotal</span><span>${money(subtotal)}</span></div>`
          : `<div class="sum-row"><span>Delivery</span><span>${shipFor(zonesOf()[0], subtotal) === 0 ? '<b class="free">FREE</b>' : money(zonesOf()[0].feeUSD)}</span></div>
        <div class="sum-row" style="font-size:13px;color:var(--muted)"><span>&nbsp;</span><span>${freeOverUSD() > 0 ? `Free delivery over ${money(freeOverUSD())}` : ''}</span></div>
        <div class="sum-row total"><span>Estimated total</span><span>${money(round2(subtotal + shipFor(zonesOf()[0], subtotal)))}</span></div>`}
        <a class="btn block lg" href="#/checkout" style="margin-top:14px">Proceed to checkout →</a>
        <p style="font-size:12.5px;color:var(--muted);text-align:center;margin-top:10px">Coupons applied at checkout</p>
      </div>
    </div>
  </div>`;

  $$('[data-inc]', app).forEach(b => b.addEventListener('click', () => { const it = store.cart.find(x => lineKey(x) === b.dataset.inc), pr = state.products.find(x => x.id === it.id), have = store.cart.filter(x => x.id === it.id).reduce((n, x) => n + x.qty, 0);
    if (pr && have >= pr.stock) { toast(`Only ${pr.stock} available.`, 'warn'); return; }
    setQty(b.dataset.inc, it.qty + 1); renderCart(app); }));
  $$('[data-dec]', app).forEach(b => b.addEventListener('click', () => { setQty(b.dataset.dec, (store.cart.find(x => lineKey(x) === b.dataset.dec).qty) - 1); renderCart(app); }));
  $$('[data-del]', app).forEach(b => b.addEventListener('click', () => { setQty(b.dataset.del, 0); renderCart(app); toast('Item removed'); }));
  $$('[data-setsize]', app).forEach(sel => sel.addEventListener('change', () => {
    if (!sel.value) return;
    const cart = store.cart, it = cart.find(x => lineKey(x) === sel.dataset.setsize);
    if (!it) return;
    const other = cart.find(x => x !== it && x.id === it.id && x.size === sel.value);
    if (other) { other.qty += it.qty; cart.splice(cart.indexOf(it), 1); } else it.size = sel.value;
    store.cart = cart; renderCart(app);
  }));
  $$('[data-qty]', app).forEach(inp => inp.addEventListener('change', () => {
    setQty(inp.dataset.qty, Math.max(0, parseInt(inp.value, 10) || 0)); renderCart(app);
  }));
  guardImages(app);
}

/* ----- Checkout ----- */
async function renderCheckout(app) {
  if (!requireUser('checkout')) return;
  const rows = cartRows();
  if (!rows.length) { renderCart(app); return; }
  if (rows.some(r => hasSizes(r.p) && !r.size)) { toast('Please choose a size for every item.', 'warn'); renderCart(app); return; }
  const subtotal = round2(rows.reduce((s, r) => s + r.p.priceUSD * r.qty, 0));
  const pd = state.settings.paymentDetails || { bank: {}, momo: [] };
  const momoOpts = (pd.momo || []).filter(m => m.number);
  const bankOk = !!(pd.bank && pd.bank.bankName && pd.bank.accountName && pd.bank.accountNumber);
  const AVAIL = (state.settings.paymentMethods || []).filter(m => m !== 'momo' || momoOpts.length);
  checkoutState = { method: AVAIL.includes(checkoutState.method) ? checkoutState.method : AVAIL[0] || '', coupon: checkoutState.coupon, zone: zonesOf().some(z => z.name === checkoutState.zone) ? checkoutState.zone : zonesOf()[0].name };

  app.innerHTML = `
  <div class="container page">
    <div class="crumb"><a href="#/">Home</a> / <a href="#/cart">Cart</a> / Checkout</div>
    <h1 class="page-title">Checkout</h1>
    <p class="page-sub">Complete your delivery details and choose how to pay.</p>
    <div class="checkout-layout">
      <div>
        <div class="panel">
          <h2>1 · Delivery details</h2>
          <div class="form-row">
            <div class="field"><label>Full name *</label><input id="ckName" value="${esc(state.user.name)}" placeholder="Your name"></div>
            <div class="field"><label>Phone *</label><input id="ckPhone" value="${esc(state.user.phone || '')}" placeholder="+232 77 ..."></div>
          </div>
          <div class="field" id="zoneField"><label>Delivery area *</label>
            <select id="ckZone">${zonesOf().map(z => `<option value="${esc(z.name)}" ${checkoutState.zone === z.name ? 'selected' : ''}>${esc(z.name)} · ${z.feeUSD ? money(z.feeUSD) : 'Free'}</option>`).join('')}</select></div>
          <div class="hint" id="zoneFree" style="display:none;margin:-6px 0 12px;color:var(--ok);font-weight:600">🎉 Free delivery on this order — no delivery area needed.</div>
          <div class="field"><label>Street address *</label><input id="ckLine1" placeholder="House number, street"></div>
          <div class="form-row">
            <div class="field"><label>City / Town *</label><input id="ckCity" value="${esc(state.user.city || 'Freetown')}" placeholder="Freetown"></div>
            <div class="field"><label>Region</label>
              <select id="ckRegion">
                ${['Western Area', 'Bo', 'Bombali', 'Bonthe', 'Kailahun', 'Kenema', 'Koinadugu', 'Kono', 'Port Loko', 'Pujehun', 'Tonkolili'].map(r => `<option ${state.user.city === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field"><label>Delivery notes (optional)</label><textarea id="ckNotes" placeholder="Landmark, best time to call…"></textarea></div>
        </div>

        <div class="panel">
          <h2>2 · Payment method</h2>
          <div class="pay-methods" id="payMethods">
            ${AVAIL.includes('monime') ? `<button class="pay-method" data-m="monime"><span class="ico">💳</span><b>${state.settings.cardsEnabled ? 'Card or mobile money' : 'Pay online with mobile money'}</b><span>${state.settings.cardsEnabled ? 'Visa, Mastercard, ' : ''}Orange Money, Afrimoney. Dial a code on your phone</span></button>` : ''}
            ${momoOpts.length ? `<button class="pay-method" data-m="momo"><span class="ico">📱</span><b>Mobile Money</b><span>${esc(momoOpts.map(m => m.provider).join(', '))}</span></button>` : ''}
            ${AVAIL.length ? '' : '<div class="error-text">Online payments are being set up. Please check back soon.</div>'}
          </div>
          <div id="methodHint" style="background:var(--brand-xl);border-radius:10px;padding:12px 14px;font-size:13.5px;color:var(--ink-2);margin-top:12px"></div>
        </div>
      </div>

      <div class="panel summary">
        <h2>Your order</h2>
        <div class="mini-items">
          ${rows.map(r => `
          <div class="mini-item">
            <img src="${esc(r.p.image)}" alt="">
            <div><b>${esc(r.p.name)}</b><span>${r.size ? 'Size ' + esc(r.size) + ' · ' : ''}${unitOf(r.p) ? esc(unitCount(r.p, r.qty)) + ' (' + esc(unitNote(r.p)) + ')' : 'Qty ' + r.qty} · ${money(r.p.priceUSD)} each</span></div>
            <span class="m-price">${money(round2(r.p.priceUSD * r.qty))}</span>
          </div>`).join('')}
        </div>
        <div id="sumBox"></div>
        <div class="coupon-row">
          <input id="ckCoupon" placeholder="Coupon code" value="${checkoutState.coupon ? esc(checkoutState.coupon.code) : ''}">
          <button class="btn ghost sm" id="ckCouponBtn">Apply</button>
        </div>
        <button class="btn block lg" id="placeBtn">Place order · <span id="placeAmt"></span></button>
        <p style="font-size:12.5px;color:var(--muted);text-align:center;margin-top:10px">🔒 We never ask for your card number or wallet PIN. Mobile money and bank payments are checked by our team.</p>
      </div>
    </div>
  </div>`;

  const HINTS = {
    monime: 'You will be taken to our secure payment page, where you get a short code to dial on your phone to pay with mobile money. We never see your PIN. Your order is confirmed automatically once you pay.',
    momo: 'After placing your order, send the total to our mobile money number and enter the transaction ID. Our team verifies it, then your order moves forward.',
    '': ''
  };
  function calc() {
    const sub = round2(rows.reduce((s, r) => s + r.p.priceUSD * r.qty, 0));
    const disc = checkoutState.coupon ? round2(sub * checkoutState.coupon.percent / 100) : 0;
    const zone = zonesOf().find(z => z.name === checkoutState.zone) || zonesOf()[0];
    const ship = shipFor(zone, sub - disc);
    return { sub, disc, ship, total: round2(sub - disc + ship) };
  }
  let placing = false;
  function refreshSummary() {
    const c = calc();
    $('#sumBox', app).innerHTML = `
      <div class="sum-row"><span>Subtotal</span><b>${money(c.sub)}</b></div>
      ${c.disc ? `<div class="sum-row" style="color:var(--ok)"><span>Coupon ${esc(checkoutState.coupon.code)} (−${checkoutState.coupon.percent}%)</span><b>−${money(c.disc)}</b></div>` : ''}
      <div class="sum-row"><span>Delivery</span><span>${c.ship === 0 ? '<b class="free">FREE</b>' : money(c.ship)}</span></div>
      <div class="sum-row total"><span>Total</span><span>${money(c.total)}</span></div>
      `;
    $('#placeAmt', app).textContent = money(c.total);
    // the area picker only appears while delivery still costs something
    const free = isFreeShip(c.sub - c.disc);
    $('#zoneField', app).style.display = free ? 'none' : '';
    $('#zoneFree', app).style.display = free ? '' : 'none';
  }
  function selectMethod(m) {
    checkoutState.method = m;
    const pb = $('#placeBtn', app);   // changing the method always gives you a fresh, clickable button
    if (pb && !placing) { pb.disabled = false; pb.innerHTML = 'Place order · <span id="placeAmt"></span>'; $('#placeAmt', app).textContent = money(calc().total); }
    $$('.pay-method', app).forEach(b => b.classList.toggle('on', b.dataset.m === m));
    $('#methodHint', app).textContent = HINTS[m] || '';
    if (!m && pb) { pb.disabled = true; }
  }
  $$('.pay-method', app).forEach(b => b.addEventListener('click', () => selectMethod(b.dataset.m)));
  selectMethod(checkoutState.method);
  refreshSummary();

  $('#ckCouponBtn', app).addEventListener('click', async () => {
    const code = $('#ckCoupon', app).value.trim();
    if (!code) { checkoutState.coupon = null; refreshSummary(); return; }
    const btn = $('#ckCouponBtn', app); btn.disabled = true; btn.textContent = '…';
    try {
      checkoutState.coupon = await api('/api/coupons/validate?code=' + encodeURIComponent(code));
      toast(`Coupon applied: −${checkoutState.coupon.percent}%`);
      refreshSummary();
    } catch (e) {
      checkoutState.coupon = null; refreshSummary(); toast(e.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Apply'; }
  });

  $('#ckZone', app).addEventListener('change', (e) => { checkoutState.zone = e.target.value; refreshSummary(); });
  $('#placeBtn', app).addEventListener('click', async () => {
    const address = {
      fullName: $('#ckName', app).value.trim(), phone: $('#ckPhone', app).value.trim(),
      line1: $('#ckLine1', app).value.trim(), city: $('#ckCity', app).value.trim(),
      region: $('#ckRegion', app).value, zone: isFreeShip(calc().sub - calc().disc) ? '' : $('#ckZone', app).value
    };
    if (!address.fullName || !address.phone || !address.line1 || !address.city) {
      toast('Please fill in all required delivery fields.', 'err'); return;
    }
    const btn = $('#placeBtn', app); btn.disabled = true; btn.textContent = 'Placing order…'; placing = true;
    try {
      const { order, payment } = await api('/api/orders', {
        method: 'POST',
        body: {
          items: store.cart.map(i => ({ productId: i.id, qty: i.qty, size: i.size || '' })),
          address, paymentMethod: checkoutState.method,
          coupon: checkoutState.coupon ? checkoutState.coupon.code : null,
          notes: $('#ckNotes', app).value.trim()
        }
      });
      // Online payments keep the cart until the money is confirmed, so a customer who backs out of the payment page loses nothing.
      if (payment && payment.method === 'monime') { try { localStorage.setItem('lm_pendpay', order.id); } catch { /* ignore */ } } else store.cart = [];
      checkoutState.coupon = null;
      await refreshProducts();
      toast('Order ' + order.id + ' placed 🎉');
      if (payment && payment.method === 'monime') {
        toast('Order ' + order.id + ' placed. Taking you to secure payment…');
        try { const r = await api('/api/orders/' + encodeURIComponent(order.id) + '/monime/start', { method: 'POST', body: {} }); location.href = r.url; return; }
        catch (e) { toast(e.message, 'warn'); go('#/order/' + order.id); }
      } else if (payment && (payment.method === 'momo' || payment.method === 'bank')) {
        openTransferModal(payment, order);
      } else {
        go('#/order/' + order.id);
      }
    } catch (e) {
      toast(e.message, 'err'); btn.disabled = false; btn.innerHTML = 'Place order · <span id="placeAmt"></span>'; refreshSummary();
    } finally { placing = false; }
  });
  guardImages(app);
}

/* ----- Bank transfer / mobile money: the customer pays the store, then submits the transaction ID ----- */
const nleText = (usd, rate) => 'Le ' + (usd * (rate || state.settings.exchangeRate)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function transferPanelHtml(payment, order) {
  const pd = state.settings.paymentDetails || { bank: {}, momo: [] };
  const amount = `<b style="font-size:19px">${nleText(payment.amountUSD, payment.exchangeRate)}</b> <span style="font-size:12.5px;color:var(--muted)"></span>`;
  if (payment.method === 'momo') {
    const list = (pd.momo || []).filter(m => m.number);
    return `
      <div class="bank-box">Send exactly ${amount} to one of these numbers:
        <div class="acc">
          ${list.map(m => `<div style="margin-top:6px"><b>${esc(m.provider)}</b>: <b>${esc(m.number)}</b><br><span style="color:var(--muted);font-size:13px">Name: ${esc(m.accountName)}</span></div>`).join('')}
          <div style="margin-top:8px">Reference / note: <b>${esc(order.id)}</b></div>
        </div>
      </div>
      <div class="form-row">
        <div class="field"><label>Provider you paid with</label><select id="trProvider">${list.map(m => `<option>${esc(m.provider)}</option>`).join('')}</select></div>
        <div class="field"><label>Phone you sent from</label><input id="trPhone" type="tel" value="${esc((state.user && state.user.phone) || '')}" placeholder="+232 7X XXX XXX"></div>
      </div>
      <div class="field"><label>Transaction ID from the confirmation SMS</label><input id="trRef" value="${esc(payment.reference || '')}" placeholder="e.g. MP260101.1234.A12345"></div>
      <div id="trError"></div>
      <button class="btn block" id="trSubmit">I have paid — submit transaction ID</button>`;
  }
  const b = pd.bank || {};
  return `
    <div class="bank-box">Transfer exactly ${amount} to:
      <div class="acc">
        Account name: <b>${esc(b.accountName)}</b><br>
        Bank: <b>${esc(b.bankName)}</b>${b.branch ? ' · ' + esc(b.branch) : ''}<br>
        Account no: <b>${esc(b.accountNumber)}</b><br>
        Reference: <b>${esc(order.id)}</b>
      </div>
    </div>
    <div class="field"><label>Transfer reference / transaction ID</label><input id="trRef" value="${esc(payment.reference || '')}" placeholder="From your bank receipt or app"></div>
    <div id="trError"></div>
    <button class="btn block" id="trSubmit">I have paid — submit reference</button>`;
}
function wireTransfer(root, payment, onDone) {
  const btn = $('#trSubmit', root);
  btn.addEventListener('click', async () => {
    const label = btn.textContent; btn.disabled = true; btn.textContent = 'Submitting…';
    $('#trError', root).innerHTML = '';
    try {
      const body = { reference: $('#trRef', root).value };
      if (payment.method === 'momo') { body.provider = $('#trProvider', root).value; body.senderPhone = $('#trPhone', root).value; }
      await api('/api/payments/' + payment.id + '/submit-reference', { method: 'POST', body });
      onDone();
    } catch (e) {
      $('#trError', root).innerHTML = `<div class="error-text">${esc(e.message)}</div>`;
      btn.disabled = false; btn.textContent = label;
    }
  });
}
function openTransferModal(payment, order) {
  const momo = payment.method === 'momo';
  const m = openModal(`
    <div class="modal-head"><h3>${momo ? '📱 Mobile money' : '🏦 Bank transfer'}</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <p style="font-size:14.5px;color:var(--ink-2);margin-bottom:12px">Your order <b>${esc(order.id)}</b> is reserved. Pay it, then enter your ${momo ? 'transaction ID' : 'reference'} below.</p>
      ${transferPanelHtml(payment, order)}
      <p style="font-size:12.5px;color:var(--muted);text-align:center;margin-top:10px">Our team checks your payment and your order moves to “Paid”. You can also do this later from My Orders.</p>
    </div>`, '', () => go('#/order/' + order.id)); // closing the box without paying takes you to the order, where you can still pay or change the method
  wireTransfer(m, payment, () => {
    closeModal();
    toast('Submitted — awaiting verification ⏳', 'warn');
    go('#/order/' + order.id);
  });
}

/* ----- Orders ----- */
async function renderOrders(app) {
  if (!requireUser('orders')) return;
  const orders = await api('/api/orders');
  app.innerHTML = `
  <div class="container page">
    <h1 class="page-title">My orders</h1>
    <p class="page-sub">Hi ${esc(state.user.name.split(' ')[0])} — track and manage your purchases.</p>
    ${orders.length ? orders.map(o => `
      <a class="order-card" href="#/order/${esc(o.id)}" style="color:inherit">
        <div>
          <div class="o-id">#${esc(o.id)}</div>
          <div class="o-meta">${fmtDate(o.createdAt)} · ${o.items.length} item${o.items.length === 1 ? '' : 's'} · ${METHOD[o.paymentMethod] ? METHOD[o.paymentMethod].icon + ' ' + METHOD[o.paymentMethod].label : ''}</div>
        </div>
        <div>${pill(o.status)}${o.paymentStatus === 'paid' ? '' : ` <span style="margin-left:6px">${pill(o.paymentStatus)}</span>`}</div>
        <div class="o-total">${money(o.totalUSD, o.exchangeRate)}</div>
        ${o.status === 'delivered' && !o.receivedAt ? `<button class="btn sm" data-recv="${esc(o.id)}">✓ Received</button>` : o.receivedAt ? '<div class="btn ghost sm" style="color:var(--ok)">Received ✓</div>' : '<div class="btn ghost sm">View →</div>'}
      </a>`).join('')
      : `<div class="empty-state"><div class="big">📦</div><h3>No orders yet</h3><p>When you place an order it will show up here.</p><a class="btn" href="#/shop">Start shopping</a></div>`}
  </div>`;
  guardImages(app);
  $$('[data-recv]', app).forEach(b => b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation(); b.disabled = true;
    try { await api('/api/orders/' + encodeURIComponent(b.dataset.recv) + '/received', { method: 'POST', body: {} }); toast('Thanks! Marked as received ✅'); loadNotifs(); renderOrders(app); }
    catch (err) { toast(err.message); b.disabled = false; }
  }));
}

async function renderOrder(app, id, params) {
  if (!requireUser('order/' + id)) return;
  if (params && params.get('paid')) {   // back from Monime: confirm with the server, which asks Monime directly
    history.replaceState(null, '', '#/order/' + id);
    app.innerHTML = '<div class="container page"><div class="empty-state"><div class="big">⏳</div><h3>Confirming your payment…</h3><p>This takes a few seconds.</p></div></div>';
    let paid = false;
    for (let i = 0; i < 4 && !paid; i++) {
      try { paid = (await api('/api/orders/' + encodeURIComponent(id) + '/monime/check', { method: 'POST', body: {} })).paid; } catch { /* try again */ }
      if (!paid) await new Promise(r => setTimeout(r, 2500));
    }
    toast(paid ? 'Payment received. Thank you!' : 'We have not received your payment yet. If you paid, it will appear shortly.', paid ? '' : 'warn');
  }
  let o;
  try { o = await api('/api/orders/' + encodeURIComponent(id)); }
  catch (e) {
    app.innerHTML = `<div class="container page"><div class="empty-state"><div class="big">😕</div><h3>Order not found</h3><p>${esc(e.message)}</p><a class="btn" href="#/orders">My orders</a></div></div>`;
    return;
  }
  // Keep the page in step with the store: if the order changes while it is open (paid, shipped, delivered), refresh it.
  clearInterval(renderOrder.timer);
  const orderSig = (x) => [x.status, x.paymentStatus, x.receivedAt || '', (x.events || x.history || []).length].join('|');
  const firstSig = orderSig(o);
  renderOrder.timer = setInterval(async () => {
    if (!/^order\//.test(route.last || '')) { clearInterval(renderOrder.timer); return; }
    if (document.visibilityState !== 'visible' || document.querySelector('.modal-back, .modal')) return;
    try {
      const n = await api('/api/orders/' + encodeURIComponent(id));
      if (orderSig(n) !== firstSig) { clearInterval(renderOrder.timer); route(); }
    } catch { /* offline: try again next time */ }
  }, 15000);
  try {
    if (localStorage.getItem('lm_pendpay') === o.id) {
      if (o.paymentStatus === 'paid') { store.cart = []; localStorage.removeItem('lm_pendpay'); }
      else if (o.status === 'cancelled') localStorage.removeItem('lm_pendpay');
    }
  } catch { /* ignore */ }
  const payments = o.payments || [];
  const activePay = payments.find(p => ['pending', 'submitted', 'failed'].includes(p.status));
  const completedPay = payments.find(p => p.status === 'completed');
  const flowIdx = ORDER_FLOW.indexOf(o.status);
  const cancelled = o.status === 'cancelled';

  const timeline = cancelled ? `
    <div class="tl-step done"><div class="tl-dot">✓</div><div><b>Order placed</b><span>${fmtDate(o.createdAt)}</span></div></div>
    <div class="tl-step current"><div class="tl-dot">✕</div><div><b>Cancelled</b><span>${o.refund ? 'Your refund is being arranged.' : 'The store cancelled this order.'}</span></div></div>
    ${o.refund ? `<div class="tl-step ${o.refund.status === 'sent' ? 'done' : 'current'}"><div class="tl-dot">${o.refund.status === 'sent' ? '✓' : '↩'}</div><div><b>Refund ${o.refund.status === 'sent' ? 'sent' : 'on its way'}</b><span>${o.refund.status === 'sent' ? fmtDate(o.refund.sentAt) : 'Due by ' + fmtDay(o.refund.due)}</span></div></div>` : ''}`
    : ORDER_FLOW.map((s, i) => {
      const delivered = o.status === 'delivered';
      const isDone = delivered || i < flowIdx;
      const isCurrent = !delivered && i === flowIdx;
      const ev = (o.tracking || []).find(t => t.status === s);   // when this step happened
      let when;
      if (i === 0) when = fmtDate(o.createdAt);
      else if (ev) when = fmtDate(ev.at);
      else if (i === 1 && completedPay) when = fmtDate(completedPay.updatedAt || completedPay.createdAt);
      else when = isDone ? 'Done' : isCurrent ? 'In progress' : 'Pending';
      if (s === 'shipped' && o.eta && !delivered && i <= flowIdx) when += `<br><b style="color:var(--brand-d)">Estimated arrival: ${esc(fmtEta(o.eta))}</b>`;
      return `<div class="tl-step ${isDone ? 'done' : isCurrent ? 'current' : ''}"><div class="tl-dot">${isDone ? '✓' : i + 1}</div><div><b>${ORDER_LABELS[s]}</b><span>${when}</span></div></div>`;
    }).join('');

  app.innerHTML = `
  <div class="container page">
    <div class="crumb"><a href="#/">Home</a> / <a href="#/orders">My orders</a> / #${esc(o.id)}</div>
    <div class="order-hero">
      <div class="check">${cancelled ? '✕' : flowIdx >= 4 ? '🎉' : '✓'}</div>
      <h1>${cancelled ? 'Order cancelled' : flowIdx >= 4 ? 'Order delivered!' : 'Order confirmed!'}</h1>
      <p>${cancelled ? 'This order was cancelled by the store.' : `Thanks ${esc(o.address.fullName.split(' ')[0])} — we'll keep you posted at every step.`}</p>
      <div class="o-id-big">#${esc(o.id)}</div>
      <div style="margin-top:14px">${pill(o.status)} ${o.paymentStatus === 'paid' ? '' : pill(o.paymentStatus)}</div>
      ${o.status === 'delivered' ? (o.receivedAt
        ? `<div class="recv-box done"><b>✅ Received</b><span style="font-size:14px">You confirmed on ${fmtDate(o.receivedAt)}. Enjoy! If you love it, leave a review on the product page.</span></div>`
        : `<div class="recv-box"><b>📦 Did your order arrive?</b><span style="font-size:14px;display:block;margin-bottom:12px">Tap Received so we know it reached you safely. If something is wrong, contact us instead.</span><button class="btn" id="recvBtn">✓ I received my order</button></div>`) : ''}
      ${cancelled && o.refund ? `<div class="panel" style="margin:16px auto 0;max-width:520px;text-align:left;border-left:4px solid var(--brand)"><b>${o.refund.status === 'sent' ? 'Refund sent' : 'Refund within 3 working days'}</b><div style="font-size:14px;margin-top:6px;line-height:1.6">${o.refund.status === 'sent'
        ? `We sent <b>${money(o.refund.amountUSD, o.refund.exchangeRate)}</b> to ${esc(o.refund.to)} on ${fmtDate(o.refund.sentAt)}${o.refund.sentRef ? ' (transaction ID ' + esc(o.refund.sentRef) + ')' : ''}.`
        : `We will refund <b>${money(o.refund.amountUSD, o.refund.exchangeRate)}</b> by <b>${fmtDay(o.refund.due)}</b>, the same way you paid: to ${esc(o.refund.to)}.`}</div></div>` : ''}
    </div>

    <div class="order-layout">
      <div>
        <div class="panel">
          <h2>Order progress</h2>
          <div class="timeline">${timeline}</div>
        </div>

        ${(() => {
          const ev = [...(o.tracking || [])].sort((a, b) => new Date(b.at) - new Date(a.at));
          if (!ev.length) return '';
          return `<div class="panel">
            <h2>📦 Delivery tracking</h2>
            ${o.eta && !['delivered', 'cancelled'].includes(o.status) ? `<div class="track-eta"><small>Estimated arrival</small><b>${esc(fmtEta(o.eta))}</b></div>` : ''}
            <div class="track-now"><small>${o.status === 'delivered' ? 'Delivered to' : 'Package is now at'}</small>
              <b>${esc(ev[0].location || 'Location not updated yet')}</b><span>${fmtDate(ev[0].at)}</span></div>
            <ul class="track-list">${ev.map((t, i) => `<li class="${i === 0 ? 'now' : ''}"><b>${esc(t.note)}</b>${t.location ? `<div>${esc(t.location)}</div>` : ''}<small>${fmtDate(t.at)}</small></li>`).join('')}</ul>
          </div>`;
        })()}

        ${activePay && activePay.method === 'monime' && o.status === 'awaiting_payment' ? `
        <div class="panel" id="payPanel">
          <h2>💳 Complete your payment</h2>
          <p style="font-size:14px;color:var(--muted);margin:0 0 12px">Pay with mobile money on our secure payment partner's page: you get a short code to dial on your phone. Your order is confirmed automatically once you pay.</p>
          <button class="btn block lg" id="monimePay">Pay ${money(o.totalUSD, o.exchangeRate)} now</button>
          <div id="monimeErr"></div>
        </div>` : ''}
        ${activePay && ['bank', 'momo'].includes(activePay.method) && o.status === 'awaiting_payment' ? `
        <div class="panel" id="payPanel">
          <h2>${activePay.method === 'momo' ? '📱 Pay with mobile money' : '🏦 Pay by bank transfer'}</h2>
          ${activePay.status === 'submitted'
            ? `<div class="ok-text">Reference <b>${esc(activePay.reference)}</b> submitted — our team is verifying it. Your order moves to “Paid” once confirmed.</div>`
            : `${activePay.status === 'failed' ? `<div class="error-text" style="margin-bottom:12px">Your last payment could not be verified${activePay.note ? ': ' + esc(activePay.note) : ''}. Check the details and submit the correct reference.</div>` : ''}${transferPanelHtml(activePay, o)}`}
        </div>` : ''}

        <div class="panel">
          ${(o.itemRefunds || []).length ? `<div class="item-changes"><b>Changes to your order</b>${o.itemRefunds.map(r => `<div>${r.qty > 1 ? r.qty + ' × ' : ''}${esc(r.name)} was removed (${esc(String(r.reason).toLowerCase())}).${r.status === 'pending' ? ` We will refund <b>${money(r.amountUSD, r.exchangeRate)}</b> to ${esc(r.to)} by <b>${fmtDay(r.due)}</b>.` : r.status === 'sent' ? ` Refund of <b>${money(r.amountUSD, r.exchangeRate)}</b> sent ${fmtDate(r.sentAt)}${r.sentRef ? ' (ID ' + esc(r.sentRef) + ')' : ''}.` : ''}</div>`).join('')}</div>` : ''}
          <h2>Items (${o.items.length})</h2>
          ${o.items.map(it => `
            <div class="item-line">
              <img src="${esc(it.image)}" alt="">
              <div class="m"><b>${esc(it.name)}</b><span>${it.size ? 'Size ' + esc(it.size) + ' · ' : ''}${it.unit ? esc(unitCount(it, it.qty)) + ' (' + esc(unitNote(it)) + ')' : 'Qty ' + it.qty} · ${money(it.priceUSD, o.exchangeRate)} each</span></div>
              <div class="amt">${money(round2(it.priceUSD * it.qty))}</div>
            </div>`).join('')}
        </div>

        <div class="panel">
          <h2>Delivery address</h2>
          <p style="font-size:14.5px;color:var(--ink-2);line-height:1.8">
            <b>${esc(o.address.fullName)}</b><br>${esc(o.address.line1)}<br>${esc(o.address.city)}${o.address.region ? ', ' + esc(o.address.region) : ''}<br>📞 ${esc(o.address.phone)}
            ${o.notes ? '<br>📝 ' + esc(o.notes) : ''}
          </p>
        </div>
      </div>

      <div>
        <div class="panel">
          <h2>Payment</h2>
          <div class="kv"><span>Method</span><b>${METHOD[o.paymentMethod] ? METHOD[o.paymentMethod].icon + ' ' + METHOD[o.paymentMethod].label : esc(o.paymentMethod)}</b></div>
          <div class="kv"><span>Status</span><b>${pill(o.paymentStatus)}</b></div>
          ${payments.map(p => `
            <div style="border-top:1px solid var(--line);margin-top:8px;padding-top:8px;font-size:13px;color:var(--muted)">
              <div style="display:flex;justify-content:space-between;gap:8px"><b style="color:var(--ink)">${esc(p.id)}</b> ${pill(p.status)}</div>
              ${isAdmin()
                ? `<div>${esc(p.note || '')} ${p.reference ? '· Ref: <b>' + esc(p.reference) + '</b>' : ''}</div><div>${esc(p.side)}-side · ${fmtDate(p.createdAt)}</div>`
                : `<div>${{ completed: '✅ Payment verified', submitted: 'We received your details and are verifying your payment', pending: 'Waiting for your payment', failed: 'Payment could not be verified — please submit it again' }[p.status] || ''} · ${fmtDate(p.updatedAt || p.createdAt)}</div>`}
            </div>`).join('')}
        </div>
        <div class="panel">
          <h2>Order total</h2>
          <div class="kv"><span>Subtotal</span><b>${money(o.subtotalUSD, o.exchangeRate)}</b></div>
          ${o.discountUSD ? `<div class="kv"><span>Discount ${o.coupon ? '(' + esc(o.coupon) + ')' : ''}</span><b style="color:var(--ok)">−${money(o.discountUSD, o.exchangeRate)}</b></div>` : ''}
          <div class="kv"><span>Delivery</span><b>${o.shippingUSD === 0 ? 'FREE' : money(o.shippingUSD, o.exchangeRate)}</b></div>
          <div class="kv total"><span>Total</span><span>${money(o.totalUSD, o.exchangeRate)}</span></div>
        </div>
        ${(() => {
          const canSwitch = o.status === 'awaiting_payment' && o.paymentStatus === 'unpaid' && !(activePay && ['submitted', 'completed'].includes(activePay.status));
          if (!canSwitch) return '';
          const pd = state.settings.paymentDetails || { bank: {}, momo: [] };
          const opts = [
            ...((state.settings.paymentMethods || []).includes('monime') ? [['monime', '💳 Pay online with mobile money']] : []),
            ...((pd.momo || []).some(m => m.number) ? [['momo', '📱 Send mobile money to our number']] : []),
          ].filter(x => x[0] !== o.paymentMethod && (state.settings.paymentMethods || []).includes(x[0]));
          return opts.length ? `<div class="panel" id="methodPanel"><h3>Change payment method</h3>
            <p style="font-size:13.5px;color:var(--muted);margin-bottom:10px">Not paid yet? You can switch before you send any money.</p>
            <div style="display:flex;flex-direction:column;gap:8px">${opts.map(x => `<button class="btn ghost block" data-newm="${x[0]}">${x[1]}</button>`).join('')}</div></div>` : '';
        })()}
        <div style="display:flex;flex-direction:column;gap:10px">
          <a class="btn ghost block" href="#/orders">← All my orders</a>
        </div>
      </div>
    </div>
  </div>`;

  const rb = $('#recvBtn', app);
  if (rb) rb.addEventListener('click', async () => {
    rb.disabled = true;
    try { await api('/api/orders/' + encodeURIComponent(o.id) + '/received', { method: 'POST', body: {} }); toast('Thanks! Marked as received ✅'); loadNotifs(); renderOrder(app, id); }
    catch (err) { toast(err.message); rb.disabled = false; }
  });
  $$('[data-newm]', app).forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const { payment } = await api('/api/orders/' + id + '/payment-method', { method: 'POST', body: { method: b.dataset.newm } });
      toast('Payment method changed ✅');
      await renderOrder(app, id);
      if (payment) { const pn = $('#payPanel', app); if (pn) pn.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
  const mp = $('#monimePay', app);
  if (mp) mp.addEventListener('click', async () => {
    mp.disabled = true; mp.textContent = 'Opening secure payment…';
    try { const r = await api('/api/orders/' + encodeURIComponent(o.id) + '/monime/start', { method: 'POST', body: {} }); location.href = r.url; }
    catch (e) { mp.disabled = false; mp.textContent = 'Try again'; $('#monimeErr', app).innerHTML = `<div class="error-text" style="margin-top:10px">${esc(e.message)}</div>`; }
  });
  if ($('#trSubmit', app)) wireTransfer($('#payPanel', app), activePay, () => { toast('Submitted — awaiting verification ⏳', 'warn'); renderOrder(app, id); });
  guardImages(app);
}

/* ----- Wishlist ----- */
async function renderWishlist(app) {
  await refreshProducts();
  const items = store.wishlist.map(id => state.products.find(p => p.id === id)).filter(Boolean);
  app.innerHTML = `
  <div class="container page">
    <h1 class="page-title">My wishlist</h1>
    <p class="page-sub">${items.length} saved item${items.length === 1 ? '' : 's'}</p>
    ${items.length ? `<div class="grid">${items.map(pCard).join('')}</div>`
      : `<div class="empty-state"><div class="big">♡</div><h3>Your wishlist is empty</h3><p>Tap the heart on any product to save it here.</p><a class="btn" href="#/shop">Browse products</a></div>`}
  </div>`;
  bindCards(app);
  guardImages(app);
}


/* ----- Auth helpers ----- */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function pwField(id, label, { auto = 'current-password', hint = '' } = {}) {
  return `<div class="field"><label for="${id}">${label}</label>
    <div class="pw-wrap"><input id="${id}" type="password" autocomplete="${auto}" placeholder="••••••••">
      <button type="button" class="pw-eye" data-eye="${id}" aria-label="Show password" title="Show / hide password">👁</button></div>
    ${hint}</div>`;
}
function wirePw(root) {
  $$('[data-eye]', root).forEach(b => b.addEventListener('click', () => {
    const i = $('#' + b.dataset.eye, root); const show = i.type === 'password';
    i.type = show ? 'text' : 'password'; b.textContent = show ? '🙈' : '👁'; b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));
}
function pwScore(pw) {
  let n = 0;
  if (pw.length >= 8) n++; if (pw.length >= 12) n++;
  if (/[A-Za-z]/.test(pw) && /[0-9]/.test(pw)) n++;
  if (/[^A-Za-z0-9]/.test(pw) || (/[a-z]/.test(pw) && /[A-Z]/.test(pw))) n++;
  return Math.min(n, 4);
}
function wireStrength(input, meter) {
  const names = ['Too weak', 'Weak', 'Okay', 'Good', 'Strong'];
  const upd = () => {
    const v = input.value, sc = v ? pwScore(v) : -1;
    meter.innerHTML = v ? `<div class="pw-bar"><i class="s${sc}" style="width:${Math.max(1, sc) * 25}%"></i></div><span>${names[sc]} · at least 8 characters with a letter and a number</span>` : '<span>At least 8 characters with a letter and a number</span>';
  };
  input.addEventListener('input', upd); upd();
}
function pwIssue(pw) {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use at least one letter and one number in your password.';
  return '';
}
function onEnter(root, fn) { root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); fn(); } }); }

function forgotPasswordDialog(prefill = '') {
  const m = openModal(`
    <div class="modal-head"><h3>Reset your password</h3><button class="modal-x">✕</button></div>
    <div class="modal-body" id="fpBody"></div>`);
  const body = $('#fpBody', m);
  function step1() {
    body.innerHTML = `
      <p style="color:var(--ink-2);margin-bottom:12px">Enter your account email and we'll send a 6-digit code.</p>
      <div id="fpErr"></div>
      <div class="field"><label>Email</label><input id="fpEmail" type="email" autocomplete="email" value="${esc(prefill)}"></div>
      <button class="btn block" id="fpSend">Send code</button>`;
    const send = async () => {
      const email = $('#fpEmail', body).value.trim();
      if (!EMAIL_RE.test(email)) { $('#fpErr', body).innerHTML = '<div class="error-text">Enter a valid email address.</div>'; return; }
      const btn = $('#fpSend', body); btn.disabled = true; btn.textContent = 'Sending…';
      try { await api('/api/auth/forgot', { method: 'POST', body: { email } }); step2(email); }
      catch (e) { $('#fpErr', body).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; btn.disabled = false; btn.textContent = 'Send code'; }
    };
    $('#fpSend', body).addEventListener('click', send); onEnter(body, send);
  }
  function step2(email) {
    body.innerHTML = `
      <p style="color:var(--ink-2);margin-bottom:12px">If <b>${esc(email)}</b> has an account, a code was sent. It works for 15 minutes.</p>
      <div id="fpErr"></div>
      <div class="field"><label>6-digit code</label><input id="fpCode" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456" style="letter-spacing:6px;font-size:20px;text-align:center"></div>
      ${pwField('fpPw', 'New password', { auto: 'new-password', hint: '<div class="pw-meter" id="fpMeter"></div>' })}
      <button class="btn block" id="fpSave">Set new password</button>
      <button class="btn ghost block" id="fpBack" style="margin-top:8px">Use a different email</button>`;
    wirePw(body); wireStrength($('#fpPw', body), $('#fpMeter', body));
    $('#fpBack', body).addEventListener('click', step1);
    const save = async () => {
      const err = $('#fpErr', body);
      const code = $('#fpCode', body).value.trim(), password = $('#fpPw', body).value;
      if (!/^\d{6}$/.test(code)) { err.innerHTML = '<div class="error-text">Enter the 6-digit code.</div>'; return; }
      const issue = pwIssue(password); if (issue) { err.innerHTML = `<div class="error-text">${issue}</div>`; return; }
      const btn = $('#fpSave', body); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await api('/api/auth/reset', { method: 'POST', body: { email, code, password } });
        closeModal(); toast('Password updated — please sign in ✅');
      } catch (e) { err.innerHTML = `<div class="error-text">${esc(e.message)}</div>`; btn.disabled = false; btn.textContent = 'Set new password'; }
    };
    $('#fpSave', body).addEventListener('click', save); onEnter(body, save);
  }
  step1();
}

/* ----- Auth ----- */
function renderLogin(app, params, tab = 'login') {
  const adminLogin = params.get('as') === 'admin';
  // Customers may open an admin sign-in in a second window; it stays in that window only.
  if (state.user && !(adminLogin && state.user.role !== 'admin')) { go('#/'); return; }
  const next = params.get('next') || '';
  app.innerHTML = `
  <div class="auth-wrap">
    <div class="auth-card">
      <div style="text-align:center;margin-bottom:16px">
        <div class="logo-text" style="font-size:28px">ZUPA</div>
        <div class="sub" style="color:var(--muted);font-size:14px">Your everyday shopping destination</div>
      </div>
      ${adminLogin ? '<div class="demo-box" style="margin:0 0 14px">🛡️ <b>Admin sign-in.</b> This only signs in <b>this window</b>. Your customer session in other windows stays as it is.</div>' : ''}
      <div class="auth-tabs">
        <button id="tabLogin" class="${tab === 'login' ? 'on' : ''}">Sign in</button>
        <button id="tabReg" class="${tab === 'register' ? 'on' : ''}">Create account</button>
      </div>
      <div id="authBody"></div>
      ${/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname) ? `<div class="demo-box">
        <b>Demo accounts (this computer only)</b><br>
        Customer: <code>demo@zupa.sl</code> / <code>demo123</code><button class="fill" id="fillCust">Use</button>
      </div>` : ''}
    </div>
  </div>`;

  const body = $('#authBody', app);
  function drawLogin() {
    body.innerHTML = `
      <div id="authErr" aria-live="polite"></div>
      <div class="field"><label for="lgEmail">Email</label><input id="lgEmail" type="email" placeholder="you@example.com" autocomplete="email" autocapitalize="off"></div>
      ${pwField('lgPass', 'Password')}
      <div style="text-align:right;margin:-4px 0 12px"><button type="button" class="link-btn" id="lgForgot">Forgot password?</button></div>
      <button class="btn block lg" id="lgBtn">Sign in →</button>`;
    wirePw(body);
    $('#lgForgot', body).addEventListener('click', () => forgotPasswordDialog($('#lgEmail', body).value.trim()));
    const submit = async () => {
      const email = $('#lgEmail', body).value.trim(), password = $('#lgPass', body).value;
      const err = $('#authErr', body);
      if (!EMAIL_RE.test(email)) { err.innerHTML = '<div class="error-text">Enter a valid email address.</div>'; $('#lgEmail', body).focus(); return; }
      if (!password) { err.innerHTML = '<div class="error-text">Enter your password.</div>'; $('#lgPass', body).focus(); return; }
      const btn = $('#lgBtn', body); btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const { user, token } = await api('/api/auth/login', { method: 'POST', body: { email, password } });
        store.saveToken(token, user.role); state.user = user; syncHeader();
        toast('Welcome back, ' + user.name.split(' ')[0] + '!');
        go(next ? '#/' + next : (user.role === 'admin' ? '#/admin' : '#/'));
      } catch (e) {
        err.innerHTML = `<div class="error-text">${esc(e.message)}</div>`;
        $('#lgPass', body).value = '';
        btn.disabled = false; btn.textContent = 'Sign in →';
      }
    };
    $('#lgBtn', body).addEventListener('click', submit); onEnter(body, submit);
  }
  function drawRegister() {
    body.innerHTML = `
      <div id="authErr" aria-live="polite"></div>
      <div class="field"><label for="rgName">Full name</label><input id="rgName" placeholder="Your name" autocomplete="name"></div>
      <div class="field"><label for="rgEmail">Email</label><input id="rgEmail" type="email" placeholder="you@example.com" autocomplete="email" autocapitalize="off"></div>
      <div class="field"><label for="rgPhone">Phone <span style="color:var(--muted);font-weight:400">(optional)</span></label><input id="rgPhone" type="tel" placeholder="+232 77 123456" autocomplete="tel"></div>
      ${pwField('rgPass', 'Password', { auto: 'new-password', hint: '<div class="pw-meter" id="rgMeter"></div>' })}
      ${pwField('rgPass2', 'Confirm password', { auto: 'new-password' })}
      <button class="btn block lg" id="rgBtn">Create account →</button>
      <p style="font-size:12.5px;color:var(--muted);text-align:center;margin-top:10px">By creating an account you agree to ZUPA's <a href="#/terms">terms of service</a> and <a href="#/privacy">privacy policy</a>.</p>`;
    wirePw(body); wireStrength($('#rgPass', body), $('#rgMeter', body));
    const submit = async () => {
      const v = (id) => $(id, body).value.trim();
      const err = $('#authErr', body);
      const fail = (msg, id) => { err.innerHTML = `<div class="error-text">${esc(msg)}</div>`; if (id) $(id, body).focus(); };
      if (v('#rgName').length < 2) return fail('Enter your full name.', '#rgName');
      if (!EMAIL_RE.test(v('#rgEmail'))) return fail('Enter a valid email address.', '#rgEmail');
      if (v('#rgPhone') && !/^\+?[0-9 ]{8,15}$/.test(v('#rgPhone'))) return fail('Enter a valid phone number, e.g. +232 77 123456.', '#rgPhone');
      const issue = pwIssue($('#rgPass', body).value); if (issue) return fail(issue, '#rgPass');
      if ($('#rgPass', body).value !== $('#rgPass2', body).value) return fail('The two passwords do not match.', '#rgPass2');
      const btn = $('#rgBtn', body); btn.disabled = true; btn.textContent = 'Creating…';
      try {
        const r = await api('/api/auth/register', {
          method: 'POST', body: { name: v('#rgName'), email: v('#rgEmail'), phone: v('#rgPhone'), password: $('#rgPass', body).value }
        });
        if (r.verify) return drawVerify(r.email);
        store.saveToken(r.token, r.user.role); state.user = r.user; syncHeader();
        toast('Account created. Welcome to ZUPA!');
        go(next ? '#/' + next : '#/');
      } catch (e) {
        fail(e.message);
        btn.disabled = false; btn.textContent = 'Create account →';
      }
    };
    $('#rgBtn', body).addEventListener('click', submit); onEnter(body, submit);
  }
  function drawVerify(email) {
    $('.auth-tabs', app).style.display = 'none';
    body.innerHTML = `<div style="text-align:center"><div class="vf-ico">${ic('mail', 34)}</div><h2 style="margin:6px 0">Check your email</h2>
      <p style="color:var(--muted);margin:0 0 14px">We sent a 6-digit code to<br><b>${esc(email)}</b></p></div>
      <div class="field"><label for="vfCode">Verification code</label><input id="vfCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" class="vf-code"></div>
      <div id="authErr"></div><button class="btn block lg" id="vfBtn">Verify and create account</button>
      <p style="text-align:center;margin:12px 0 0;font-size:13.5px"><button class="link-btn" id="vfResend" type="button">Send a new code</button> · <button class="link-btn" id="vfBack" type="button">Change email</button></p>`;
    const err = $('#authErr', body); const fail = (m) => { err.innerHTML = `<div class="error-text">${esc(m)}</div>`; };
    $('#vfCode', body).focus();
    const go2 = async () => {
      const code = $('#vfCode', body).value.replace(/\D/g, '');
      if (code.length !== 6) return fail('Enter the 6-digit code from the email.');
      const btn = $('#vfBtn', body); btn.disabled = true; btn.textContent = 'Checking…';
      try {
        const r = await api('/api/auth/verify', { method: 'POST', body: { email, code } });
        store.saveToken(r.token, r.user.role); state.user = r.user; syncHeader();
        toast('Account created. Welcome to ZUPA!'); go(next ? '#/' + next : '#/');
      } catch (e) { fail(e.message); btn.disabled = false; btn.textContent = 'Verify and create account'; }
    };
    $('#vfBtn', body).addEventListener('click', go2); onEnter(body, go2);
    $('#vfCode', body).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); if (e.target.value.length === 6) go2(); });
    $('#vfResend', body).addEventListener('click', async () => { try { await api('/api/auth/resend', { method: 'POST', body: { email } }); err.innerHTML = '<div class="ok-text">A new code is on its way.</div>'; } catch (e) { fail(e.message); } });
    $('#vfBack', body).addEventListener('click', () => { $('.auth-tabs', app).style.display = ''; drawRegister(); });
  }
  $('#tabLogin', app).addEventListener('click', () => { $('#tabLogin', app).classList.add('on'); $('#tabReg', app).classList.remove('on'); drawLogin(); });
  $('#tabReg', app).addEventListener('click', () => { $('#tabReg', app).classList.add('on'); $('#tabLogin', app).classList.remove('on'); drawRegister(); });
  if ($('#fillCust', app)) $('#fillCust', app).addEventListener('click', () => { drawLogin(); $('#lgEmail', body).value = 'demo@zupa.sl'; $('#lgPass', body).value = 'demo123'; });
  tab === 'register' ? drawRegister() : drawLogin();
}

/* ==================== ADMIN ==================== */
function adminGate(app) {
  app.innerHTML = `
  <div class="auth-wrap">
    <div class="auth-card" style="text-align:center">
      <div style="font-size:44px;margin-bottom:8px">🔐</div>
      <h1>Admin portal</h1>
      <p class="sub">Sign in with an administrator account to manage the store.</p>
      <a class="btn block lg" href="#/login?as=admin">Sign in as admin</a>
    </div>
  </div>`;
}
const ADMIN_TABS = [
  ['dashboard', '📊', 'Dashboard'], ['products', '📦', 'Products'], ['orders', '🧾', 'Orders'],
  ['payments', '💳', 'Payments'], ['customers', '👥', 'Customers'], ['coupons', '🏷️', 'Coupons'], ['notify', '🔔', 'Notify'], ['feedback', '💬', 'Feedback'], ['admins', '🛡️', 'Admins'], ['settings', '⚙️', 'Settings']
];
async function renderAdmin(app, tab) {
  if (!state.user || state.user.role !== 'admin') { adminGate(app); return; }
  app.innerHTML = `
  <div class="container admin-layout">
    <aside class="admin-side">
      <div class="brand">ZUPA <span>ADMIN</span></div>
      ${ADMIN_TABS.map(([t, ic, lab]) => `<button data-tab="${t}" class="${tab === t ? 'on' : ''}">${ic} ${lab}</button>`).join('')}
      <div class="divider"></div>
      <a href="#/">🏪 View storefront</a>
      <a href="#/shop">🛍️ View shop</a>
    </aside>
    <div id="adminContent"><div class="loading-page"><div class="spinner"></div><p>Loading…</p></div></div>
  </div>`;
  $$('[data-tab]', app).forEach(b => b.addEventListener('click', () => go('#/admin/' + b.dataset.tab)));
  const c = $('#adminContent', app);
  try {
    if (tab === 'dashboard') await adminDashboard(c);
    else if (tab === 'products') await adminProducts(c);
    else if (tab === 'orders') await adminOrders(c);
    else if (tab === 'payments') await adminPayments(c);
    else if (tab === 'customers') await adminCustomers(c);
    else if (tab === 'coupons') await adminCoupons(c);
    else if (tab === 'notify') await adminNotify(c);
    else if (tab === 'feedback') await adminFeedback(c);
    else if (tab === 'admins') await adminAdmins(c);
    else if (tab === 'settings') adminSettings(c);
    else await adminDashboard(c);
  } catch (e) {
    c.innerHTML = `<div class="error-text">${esc(e.message)}</div>`;
  }
  guardImages(c);
}

async function adminDashboard(c) {
  const s = await api('/api/admin/stats');
  const max = Math.max(...s.days.map(d => d.total), 1);
  c.innerHTML = `
    <div class="section-head"><div><h2>Dashboard</h2><p>Store performance at a glance · ${s.products} products live</p></div></div>
    <div class="stat-grid">
      <div class="stat-card"><div class="lab">Revenue</div><div class="val">${moneyCompact(s.revenueUSD)}</div><div class="sub">all confirmed payments</div></div>
      <div class="stat-card gold"><div class="lab">Orders</div><div class="val">${s.orders}</div><div class="sub">${s.openOrders} open · ${s.paidOrders} paid</div></div>
      <div class="stat-card blue"><div class="lab">Customers</div><div class="val">${s.customers}</div><div class="sub">${s.pendingPayments} payment${s.pendingPayments === 1 ? '' : 's'} awaiting verification</div></div>
      <div class="stat-card purple"><div class="lab">Low stock</div><div class="val">${s.lowStock.length}</div><div class="sub">items with ≤ 5 units</div></div>
    </div>
    <div class="panel" id="ratePanel"></div>
    <div class="panel" id="bestPanel"></div>
    <div class="admin-grid-2">
      <div class="table-wrap">
        <h3>Recent orders</h3><div class="sub">Latest activity across the store</div>
        <table class="dtable">
          <thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead>
          <tbody>
            ${s.recent.map(o => `<tr>
              <td><a href="#/order/${esc(o.id)}"><b>#${esc(o.id)}</b></a></td>
              <td>${esc(o.address.fullName)}</td>
              <td><b>${money(o.totalUSD, o.exchangeRate)}</b></td>
              <td>${pill(o.paymentStatus)}</td>
              <td>${pill(o.status)}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div>
        <div class="panel">
          <h3 style="margin-bottom:6px">Revenue · last 7 days</h3>
          <div class="chart">
            ${s.days.map(d => `
              <div class="bar">
                <div class="col" style="height:${Math.max(4, (d.total / max) * 100)}%" title="${money(d.total)}">${d.total ? `<span class="amt">${moneyCompact(d.total)}</span>` : ''}</div>
                <div class="day">${d.label}</div>
              </div>`).join('')}
          </div>
        </div>
        <div class="panel">
          <h3 style="margin-bottom:8px">⚠️ Low stock</h3>
          ${s.lowStock.length ? s.lowStock.map(p => `
            <div class="low-stock"><span>${esc(p.name)}</span><b style="color:var(--red)">${p.stock} left</b></div>`).join('')
      : '<p style="color:var(--muted);font-size:14px">All products have healthy stock 🎉</p>'}
        </div>
      </div>
    </div>`;
  renderRatePanel($('#ratePanel', c));
  loadBestSellers($('#bestPanel', c), 0);
}

async function renderRatePanel(box) {
  const hist = await api('/api/admin/rate-history').catch(() => []);
  const last = hist[0];
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div><h3 style="margin-bottom:2px">💱 Today's exchange rate</h3>
        <div style="color:var(--muted);font-size:13px">1 US dollar = <b style="color:var(--ink)">Le ${state.settings.exchangeRate}</b>${last ? ` · set ${fmtDate(last.at)} by ${esc(last.by)}` : ''}</div></div>
      <div style="display:flex;gap:8px;align-items:center">
        <span style="font-weight:700">$1 = Le</span>
        <input id="rateIn" type="number" step="0.01" min="0.01" value="${state.settings.exchangeRate}" style="width:110px;padding:9px 10px;border:1.5px solid var(--line);border-radius:10px;font:inherit">
        <button class="btn sm" id="rateSave">Update rate</button>
      </div>
    </div>
    <div id="rateMsg"></div>
    ${hist.length > 1 ? `<details style="margin-top:10px"><summary style="cursor:pointer;color:var(--muted);font-size:13px">Rate history</summary>
      <div style="margin-top:6px;font-size:13px">${hist.slice(0, 8).map(h => `<div class="kv"><span>${fmtDate(h.at)} · ${esc(h.by)}</span><b>Le ${h.rate}</b></div>`).join('')}</div></details>` : ''}`;
  $('#rateSave', box).addEventListener('click', async () => {
    try {
      state.settings = await api('/api/admin/settings', { method: 'PUT', body: { exchangeRate: $('#rateIn', box).value } });
      await refreshProducts();
      toast('Exchange rate updated ✅');
      renderRatePanel(box);
    } catch (e) { $('#rateMsg', box).innerHTML = `<div class="error-text" style="margin-top:8px">${esc(e.message)}</div>`; }
  });
}

async function loadBestSellers(box, days) {
  const r = await api('/api/admin/best-sellers?days=' + days);
  const label = { 0: 'All time', 7: 'Last 7 days', 30: 'Last 30 days' };
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
      <div><h3 style="margin-bottom:2px">🏆 Best-selling products</h3>
        <div class="sub" style="color:var(--muted);font-size:13px">Paid orders only · updated ${fmtDate(r.generatedAt)}</div></div>
      <div class="seg">${[0, 7, 30].map(d => `<button data-bd="${d}" class="${d === days ? 'on' : ''}">${label[d]}</button>`).join('')}</div>
    </div>
    ${r.items.length ? `<div class="best-list">${r.items.map((i, n) => `
      <div class="best-row ${n === 0 ? 'top' : ''}">
        <div class="rank">${n + 1}</div>
        <img src="${esc(i.image)}" alt="">
        <div class="bi"><b>${esc(i.name)}</b><span>Last sold ${fmtDate(i.lastSoldAt)}</span></div>
        <div class="bn"><b>${i.units}</b><span>sold</span></div>
        <div class="bn"><b>${money(i.revenueUSD)}</b><span>revenue</span></div>
      </div>`).join('')}</div>`
      : '<p style="color:var(--muted);font-size:14px;margin-top:12px">No paid orders in this period yet.</p>'}`;
  $$('[data-bd]', box).forEach(b => b.addEventListener('click', () => loadBestSellers(box, parseInt(b.dataset.bd, 10))));
  guardImages(box);
}

/* ----- Bulk product import from a spreadsheet saved as CSV ----- */
function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => (first.match(new RegExp(ch === '\t' ? '\\t' : '\\' + ch, 'g')) || []).length;
  const delim = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}
const IMPORT_COLS = {
  name: ['name', 'productname', 'product', 'title'], category: ['category', 'categories', 'type'],
  priceSLE: ['pricenle', 'pricesle', 'price', 'pricele', 'priceinnle', 'nle'], stock: ['stock', 'quantity', 'qty', 'instock'],
  description: ['description', 'desc', 'details'], image: ['imageurl', 'image', 'photo', 'picture', 'imagelink'],
  sizes: ['sizes', 'size', 'availablesizes'], featured: ['featured', 'feature'], active: ['active', 'visible', 'live']
};
function importCheck(r, catMap, names) {
  const name = String(r.name || '').trim();
  if (!name) return 'Name is missing';
  const cat = catMap.get(String(r.category || '').trim().toLowerCase());
  if (!cat) return r.category ? `Unknown category “${r.category}”` : 'Category is missing';
  const priceTxt = String(r.priceSLE || '').replace(/nle|le|,|\s/gi, '');
  if (!/^\d+(\.\d+)?$/.test(priceTxt) || !(parseFloat(priceTxt) > 0)) return 'Price (Le) must be a number above 0';
  const st = String(r.stock || '').trim();
  if (st && !/^\d{1,7}$/.test(st)) return 'Stock must be a whole number';
  const img = String(r.image || '').trim();
  if (img && !/^(https:\/\/[^\s"'<>]{4,480}|(images|uploads)\/[A-Za-z0-9._-]{1,80})$/.test(img)) return 'Image must be an https:// link (or leave it empty)';
  const yn = (v) => !String(v || '').trim() || ['yes', 'y', 'true', '1', 'x', 'no', 'n', 'false', '0'].includes(String(v).trim().toLowerCase());
  if (!yn(r.featured) || !yn(r.active)) return 'Featured / Active must be yes or no';
  if (names.has(name.toLowerCase())) return 'Already in your store, or repeated in this file';
  names.add(name.toLowerCase());
  return '';
}
function importDialog(existing, cats, onDone) {
  const m = openModal(`
    <div class="modal-head"><h3>Import products from a spreadsheet</h3><button class="modal-x">✕</button></div>
    <div class="modal-body" id="impBody"></div>`, 'wide');
  const body = $('#impBody', m);
  const catMap = new Map(cats.map(x => [x.toLowerCase(), x]));
  const downloadTemplate = () => {
    const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    const csv = '﻿' + [
      ['Name', 'Category', 'Price (Le)', 'Stock', 'Description', 'Image URL', 'Featured', 'Active', 'Sizes'],
      ['Example T-shirt', cats[0] || 'Fashion', 250, 20, 'Soft cotton T-shirt', '', 'no', 'yes', 'S/M/L/XL'],
      ['Example snack pack', cats[1] || cats[0] || 'Food & Agro', 45.5, 100, '', '', 'no', 'yes', 'none']
    ].map(r => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'zupa-products-template.csv'; document.body.appendChild(a); a.click(); a.remove();
  };
  const drawStart = (msg) => {
    body.innerHTML = `
      <ol style="margin:0 0 14px 20px;line-height:1.8;color:var(--ink-2);font-size:14.5px">
        <li><button class="link-btn" id="impTpl">Download the template (CSV)</button> and open it in Excel or Google Sheets.</li>
        <li>Fill in one product per row. Required: <b>Name, Category, Price (Le)</b>. Categories must match the ones in Settings: <b>${esc(cats.join(', '))}</b>.</li>
        <li>Save or download the sheet as <b>CSV</b> (Excel: File → Save As → CSV; Google Sheets: File → Download → CSV).</li>
        <li>Choose the file below. You'll see a preview before anything is added.</li>
      </ol>
      <p style="font-size:13px;color:var(--muted);margin-bottom:12px">Photos: put an https:// link in <b>Image URL</b>, or leave it empty and add the photo afterwards with <b>Edit</b>. Products without a photo show the ZUPA placeholder.</p>
      ${msg ? `<div class="error-text" style="margin-bottom:10px">${esc(msg)}</div>` : ''}
      <div class="dropzone" id="impDrop" tabindex="0" role="button" aria-label="Choose a CSV file">
        <div class="dz-text"><b>Drag &amp; drop</b> your CSV file here<br>or <u>click to choose</u><small>.csv · up to 500 products</small></div>
        <input type="file" id="impFile" accept=".csv,text/csv" hidden>
      </div>`;
    $('#impTpl', body).addEventListener('click', downloadTemplate);
    const drop = $('#impDrop', body), file = $('#impFile', body);
    drop.addEventListener('click', () => file.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('change', () => file.files[0] && read(file.files[0]));
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => e.dataTransfer.files[0] && read(e.dataTransfer.files[0]));
  };
  const read = async (f) => {
    if (!/\.csv$/i.test(f.name) && !/csv|text\/plain/.test(f.type)) return drawStart('Please choose a .csv file. In Excel use File → Save As → CSV.');
    if (f.size > 2 * 1024 * 1024) return drawStart('That file is too large (maximum 2 MB).');
    const grid = parseCSV(await f.text());
    if (grid.length < 2) return drawStart('The file has no product rows.');
    const norm = (h) => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
    const idx = {};
    grid[0].forEach((h, i) => { const k = Object.keys(IMPORT_COLS).find(key => IMPORT_COLS[key].includes(norm(h))); if (k && idx[k] == null) idx[k] = i; });
    const missing = ['name', 'category', 'priceSLE'].filter(k => idx[k] == null);
    if (missing.length) return drawStart('Column(s) not found: ' + missing.map(k => ({ name: 'Name', category: 'Category', priceSLE: 'Price (Le)' }[k])).join(', ') + '. Please use the template.');
    if (grid.length - 1 > 500) return drawStart('Please import at most 500 products at a time.');
    const names = new Set(existing.map(p => p.name.trim().toLowerCase()));
    const rows = grid.slice(1).map((cells, i) => {
      const r = { line: i + 2 };
      for (const k of Object.keys(idx)) r[k] = (cells[idx[k]] || '').trim();
      r.problem = importCheck(r, catMap, names);
      return r;
    });
    drawPreview(rows);
  };
  const drawPreview = (rows) => {
    const ok = rows.filter(r => !r.problem), bad = rows.length - ok.length;
    body.innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <span class="tag" style="background:#e6f7ee;color:#127a45">${ok.length} ready to import</span>
        ${bad ? `<span class="tag" style="background:#fdeaea;color:#b42318">${bad} will be skipped</span>` : ''}
      </div>
      <div class="table-wrap" style="max-height:320px;overflow:auto">
        <table class="dtable"><thead><tr><th>Row</th><th>Name</th><th>Category</th><th>Price (Le)</th><th>Stock</th><th>Check</th></tr></thead>
        <tbody>${rows.slice(0, 150).map(r => `<tr><td>${r.line}</td><td>${esc(r.name)}</td><td>${esc(r.category)}</td><td>${esc(r.priceSLE)}</td><td>${esc(r.stock || '0')}</td>
          <td>${r.problem ? `<span style="color:var(--red);font-weight:600">${esc(r.problem)}</span>` : '<span style="color:#127a45;font-weight:700">✓ Ready</span>'}</td></tr>`).join('')}</tbody></table>
      </div>
      ${rows.length > 150 ? `<p style="font-size:12.5px;color:var(--muted);margin-top:6px">Showing the first 150 of ${rows.length} rows. All rows are checked.</p>` : ''}
      <div id="impErr"></div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px">
        <button class="btn ghost" id="impBack">Choose another file</button>
        <button class="btn" id="impGo" ${ok.length ? '' : 'disabled'}>Import ${ok.length} product${ok.length === 1 ? '' : 's'}</button>
      </div>`;
    $('#impBack', body).addEventListener('click', () => drawStart());
    $('#impGo', body).addEventListener('click', async () => {
      const btn = $('#impGo', body); btn.disabled = true; btn.textContent = 'Importing…';
      try {
        const res = await api('/api/admin/products/bulk', { method: 'POST', body: { rows: ok.map(({ problem, ...r }) => r) } });
        await refreshProducts();
        body.innerHTML = `
          <div style="text-align:center;padding:10px 0 6px"><div class="success-mark">✓</div>
            <h3 style="margin:8px 0 4px">${res.created} product${res.created === 1 ? '' : 's'} added</h3>
            <p style="color:var(--muted);font-size:14px">They are live in the store now. Open a product and click <b>Edit</b> to add its photo.</p></div>
          ${res.skipped.length ? `<p style="font-size:13.5px;margin-top:10px"><b>${res.skipped.length} skipped:</b></p><ul style="margin:4px 0 0 20px;font-size:13px;color:var(--ink-2)">${res.skipped.slice(0, 20).map(x => `<li>Row ${x.line}${x.name ? ' (' + esc(x.name) + ')' : ''}: ${esc(x.reason)}</li>`).join('')}</ul>` : ''}
          <button class="btn block" id="impDone" style="margin-top:16px">Done</button>`;
        $('#impDone', body).addEventListener('click', () => { closeModal(); toast(res.created + ' products imported'); onDone(); });
      } catch (e) { $('#impErr', body).innerHTML = `<div class="error-text" style="margin-top:10px">${esc(e.message)}</div>`; btn.disabled = false; btn.textContent = 'Try again'; }
    });
  };
  drawStart();
}

async function adminProducts(c) {
  const list = await api('/api/admin/products');
  const cats = state.settings.categories;
  c.innerHTML = `
    <div class="section-head">
      <div><h2>Products</h2><p>${list.length} products in catalogue</p></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="impProd">⬆ Import spreadsheet</button><button class="btn" id="addProd">＋ Add product</button></div>
    </div>
    <div class="table-wrap">
      <table class="dtable">
        <thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Featured</th><th>Active</th><th>Added by</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map(p => `<tr>
            <td><div class="mini"><img src="${esc(p.image)}" alt=""><div><b>${esc(p.name)}</b><span>${esc(p.id)}</span></div></div></td>
            <td>${esc(p.category)}</td>
            <td><b>${money(p.priceUSD)}</b></td>
            <td>${p.stock <= 5 ? `<b style="color:var(--red)">${p.stock}</b>` : p.stock}</td>
            <td><label class="switch"><input type="checkbox" data-feat="${esc(p.id)}" ${p.featured ? 'checked' : ''}><span class="slider"></span></label></td>
            <td><label class="switch"><input type="checkbox" data-act="${esc(p.id)}" ${p.active ? 'checked' : ''}><span class="slider"></span></label></td>
            <td style="font-size:13px"><b>${esc(p.createdByName || '—')}</b><br><span style="color:var(--muted);font-size:11.5px" title="Admin ID">${esc(p.createdById || '')}</span></td>
            <td><div class="actions">
              <button class="btn ghost sm" data-edit="${esc(p.id)}">Edit</button>
              <button class="btn danger sm" data-delp="${esc(p.id)}">Delete</button>
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  const openForm = (p) => {
    const m = openModal(`
      <div class="modal-head"><h3>${p ? 'Edit' : 'Add'} product</h3><button class="modal-x">✕</button></div>
      <div class="modal-body">
        <div id="pfErr"></div>
        <div class="field"><label>Name *</label><input id="pfName" value="${p ? esc(p.name) : ''}" placeholder="Product name"></div>
        <div class="form-row">
          <div class="field"><label>Category</label><select id="pfCat">${cats.map(x => `<option ${p && p.category === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
          <div class="field"><label>Price (Le) *</label><input id="pfPrice" type="number" step="0.01" min="0" value="${p ? Math.round(p.priceUSD * state.settings.exchangeRate * 100) / 100 : ''}">
            <div class="hint" id="pfUsd"></div></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Stock <small id="pfStockHint" style="font-weight:500;color:var(--muted)"></small></label><input id="pfStock" type="number" min="0" value="${p ? p.stock : 10}"></div>
          <div class="field"><label>Product image</label>
            <div class="dropzone" id="pfDrop" tabindex="0" role="button" aria-label="Upload product image">
              <img id="pfPreview" src="${esc(p ? p.image : '')}" alt="" ${p ? '' : 'hidden'}>
              <div class="dz-text" id="pfDzText"><b>Drag &amp; drop</b> an image here<br>or <u>click to choose</u> from your device<small>PNG, JPG, WEBP or GIF · max 5 MB</small></div>
              <input type="file" id="pfFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
            </div>
            <input type="hidden" id="pfImage" value="${p ? esc(p.image) : ''}">
          </div>
        </div>
        <div class="field"><label>Sold as</label>
          <div class="form-row">
            <select id="pfUnit"><option value="">Single item (default)</option>${['bundle', 'pack', 'box', 'carton', 'dozen', 'set'].map(u => `<option value="${u}" ${p && p.unit === u ? 'selected' : ''}>${cap1(u)}</option>`).join('')}</select>
            <input id="pfUnitQty" type="number" min="1" step="1" value="${p && p.unit ? p.unitQty || 1 : ''}" placeholder="Pieces in each, e.g. 100">
          </div>
          <div class="hint" id="pfUnitHint">Use this when customers buy a bundle, pack or carton instead of one piece. The price and the stock are then per bundle.</div></div>
        <div class="field"><label>More photos <small style="font-weight:500;color:var(--muted)">(optional · e.g. the item on a model, other angles · up to 8)</small></label>
          <div class="gal-edit" id="pfGal"></div>
          <input type="file" id="pfGalFile" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden>
          <div class="hint" id="pfGalMsg"></div></div>
        <div class="field"><label>Sizes <small style="font-weight:500;color:var(--muted)">(leave empty if the product has no sizes)</small></label>
          <input id="pfSizes" value="${p && Array.isArray(p.sizes) ? esc(p.sizes.join(', ')) : ''}" placeholder="S, M, L, XL, XXL">
          <div class="size-presets"><button type="button" class="btn ghost sm" data-sz="S, M, L, XL, XXL">Clothes S–XXL</button><button type="button" class="btn ghost sm" data-sz="S, M, L, XL">Gloves S–XL</button><button type="button" class="btn ghost sm" data-sz="38, 39, 40, 41, 42, 43, 44, 45">Shoes 38–45</button><button type="button" class="btn ghost sm" data-sz="">No sizes</button></div></div>
        <div class="field"><label>Description</label><textarea id="pfDesc">${p ? esc(p.description) : ''}</textarea></div>
        <div style="display:flex;gap:18px;margin-bottom:14px">
          <label style="display:flex;gap:8px;align-items:center;font-weight:600;font-size:14px"><input type="checkbox" id="pfFeat" ${p && p.featured ? 'checked' : ''}> Featured</label>
          <label style="display:flex;gap:8px;align-items:center;font-weight:600;font-size:14px"><input type="checkbox" id="pfActive" ${!p || p.active ? 'checked' : ''}> Active (visible in store)</label>
        </div>
        <button class="btn block" id="pfSave">${p ? 'Save changes' : 'Create product'}</button>
      </div>`, 'wide');
    let gallery = p && Array.isArray(p.gallery) ? [...p.gallery] : [];
    const drawGal = () => {
      $('#pfGal', m).innerHTML = gallery.map((g, i) => `<div class="gal-item"><img src="${esc(g)}" alt=""><button type="button" class="gal-x" data-gx="${i}" aria-label="Remove photo" title="Remove">✕</button></div>`).join('')
        + (gallery.length < 8 ? '<button type="button" class="gal-add" id="pfGalAdd" aria-label="Add photos"><span>＋</span>Add photos</button>' : '');
      $$('[data-gx]', m).forEach(x => x.addEventListener('click', () => { gallery.splice(+x.dataset.gx, 1); drawGal(); }));
      const add = $('#pfGalAdd', m); if (add) add.addEventListener('click', () => $('#pfGalFile', m).click());
    };
    drawGal();
    $('#pfGalFile', m).addEventListener('change', async (e) => {
      const files = [...e.target.files]; e.target.value = '';
      const msg = $('#pfGalMsg', m); msg.textContent = '';
      for (const f of files) {
        if (gallery.length >= 8) { msg.textContent = 'Maximum 8 extra photos.'; break; }
        if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { msg.textContent = 'Only PNG, JPG, WEBP or GIF images.'; continue; }
        if (f.size > 5 * 1024 * 1024) { msg.textContent = f.name + ' is too large (max 5 MB).'; continue; }
        msg.textContent = 'Uploading ' + f.name + '…';
        try {
          const dataUrl = await shrinkImage(f);
          const up = await api('/api/admin/upload', { method: 'POST', body: { dataUrl } });
          gallery.push(up.path); drawGal(); msg.textContent = '';
        } catch (er) { msg.textContent = er.message; }
      }
    });
    const syncUnit = () => {
      const u = $('#pfUnit', m).value, q = $('#pfUnitQty', m);
      q.style.display = u ? '' : 'none';
      if (u === 'dozen' && !q.value) q.value = 12;
      $('#pfStockHint', m).textContent = u ? `(number of ${u}s in stock)` : '';
      $('#pfUnitHint', m).textContent = u ? `Price (Le) is for one ${u}${q.value ? ' of ' + q.value + ' pieces' : ''}. Customers buy whole ${u}s.` : 'Use this when customers buy a bundle, pack or carton instead of one piece. The price and the stock are then per bundle.';
    };
    $('#pfUnit', m).addEventListener('change', syncUnit); $('#pfUnitQty', m).addEventListener('input', syncUnit); syncUnit();
    $$('[data-sz]', m).forEach(b => b.addEventListener('click', () => { $('#pfSizes', m).value = b.dataset.sz; }));
    const showUsd = () => { const v = parseFloat($('#pfPrice', m).value); $('#pfUsd', m).textContent = ''; void v; };
    $('#pfPrice', m).addEventListener('input', showUsd); showUsd();
    const drop = $('#pfDrop', m), file = $('#pfFile', m);
    const setImg = async (f) => {
      const err = $('#pfErr', m);
      if (!f) return;
      if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { err.innerHTML = '<div class="error-text">Please choose a PNG, JPG, WEBP or GIF image.</div>'; return; }
      if (f.size > 5 * 1024 * 1024) { err.innerHTML = '<div class="error-text">Image is too large (maximum 5 MB).</div>'; return; }
      err.innerHTML = ''; drop.classList.add('busy'); $('#pfDzText', m).innerHTML = 'Uploading…';
      try {
        const dataUrl = await shrinkImage(f);
        const up = await api('/api/admin/upload', { method: 'POST', body: { dataUrl } });
        $('#pfImage', m).value = up.path;
        const pv = $('#pfPreview', m); pv.src = up.path; pv.hidden = false;
        $('#pfDzText', m).innerHTML = '<b>Image ready ✓</b><br>Drop or click to replace';
      } catch (e) {
        err.innerHTML = `<div class="error-text">${esc(e.message)}</div>`;
        $('#pfDzText', m).innerHTML = '<b>Drag &amp; drop</b> an image here<br>or <u>click to choose</u>';
      } finally { drop.classList.remove('busy'); }
    };
    drop.addEventListener('click', () => file.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    file.addEventListener('change', () => setImg(file.files[0]));
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => setImg(e.dataTransfer.files[0]));
    if (p) $('#pfDzText', m).innerHTML = 'Current image<br><u>Click or drop to replace</u>';
    $('#pfSave', m).addEventListener('click', async () => {
      if (!$('#pfImage', m).value) { $('#pfErr', m).innerHTML = '<div class="error-text">Please add a product image.</div>'; return; }
      const btn = $('#pfSave', m); btn.disabled = true; btn.textContent = 'Saving…';
      const body = {
        name: $('#pfName', m).value.trim(), category: $('#pfCat', m).value,
        priceSLE: $('#pfPrice', m).value, stock: $('#pfStock', m).value,
        image: $('#pfImage', m).value.trim(), description: $('#pfDesc', m).value,
        featured: $('#pfFeat', m).checked, active: $('#pfActive', m).checked,
        sizes: $('#pfSizes', m).value, gallery,
        unit: $('#pfUnit', m).value, unitQty: $('#pfUnitQty', m).value
      };
      try {
        if (p) await api('/api/admin/products/' + p.id, { method: 'PUT', body });
        else await api('/api/admin/products', { method: 'POST', body });
        await refreshProducts();
        closeModal(); toast(p ? 'Product updated' : 'Product created');
        adminProducts(c);
      } catch (e) {
        $('#pfErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`;
        btn.disabled = false; btn.textContent = 'Save';
      }
    });
  };

  $('#addProd', c).addEventListener('click', () => openForm(null));
  $('#impProd', c).addEventListener('click', () => importDialog(list, cats, () => adminProducts(c)));
  $$('[data-edit]', c).forEach(b => b.addEventListener('click', () => openForm(list.find(p => p.id === b.dataset.edit))));
  $$('[data-feat]', c).forEach(t => t.addEventListener('change', async () => {
    try { await api('/api/admin/products/' + t.dataset.feat, { method: 'PUT', body: { featured: t.checked } }); toast('Updated'); }
    catch (e) { toast(e.message, 'err'); t.checked = !t.checked; }
  }));
  $$('[data-act]', c).forEach(t => t.addEventListener('change', async () => {
    try { await api('/api/admin/products/' + t.dataset.act, { method: 'PUT', body: { active: t.checked } }); await refreshProducts(); toast(t.checked ? 'Product is live' : 'Product hidden'); }
    catch (e) { toast(e.message, 'err'); t.checked = !t.checked; }
  }));
  $$('[data-delp]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Delete product?', 'The product will be removed from the store. If it appears in past orders it will be soft-deleted instead.', async () => {
      await api('/api/admin/products/' + b.dataset.delp, { method: 'DELETE' });
      await refreshProducts(); toast('Product deleted'); adminProducts(c);
    }, true);
  }));
  guardImages(c);
}

let adminOrderFilter = 'all';
const itemLines = (o) => (o.items || []).map(i => `<div class="oi-row"><img src="${esc(i.image || '')}" alt="" onerror="this.style.visibility='hidden'"><div><b>${esc(i.name)}</b><small>${i.size ? 'Size ' + esc(i.size) + ' · ' : ''}${i.unit ? esc(i.unitQty || 1) + ' ' + esc(i.unit) + ' · ' : ''}${money(i.priceUSD, o.exchangeRate)} each</small></div><span class="oi-q">× ${i.qty}</span><b class="oi-t">${money(i.priceUSD * i.qty, o.exchangeRate)}</b></div>`).join('');
const EDITABLE = ['awaiting_payment', 'paid', 'processing'];
const refundRows = (o) => (o.itemRefunds || []).map(r => `<div class="oi-ref"><div><b>${esc(r.name)}</b> × ${r.qty} removed <span class="oi-why">${esc(r.reason)}</span>
  ${r.status === 'pending' ? `<br>Refund <b>${money(r.amountUSD, r.exchangeRate)}</b> to ${esc(r.to)} · due ${fmtDay(r.due)}${r.verified ? '' : ' <span style="color:var(--danger,#c92a2a)">(payment not verified yet)</span>'}` : r.status === 'sent' ? `<br>Refund ${money(r.amountUSD, r.exchangeRate)} sent ${fmtDate(r.sentAt)} · ID ${esc(r.sentRef)}` : '<br>Not paid, so nothing to refund'}</div>
  ${r.status === 'pending' ? `<button class="btn gold sm" data-irsent="${esc(r.id)}">Mark sent</button>` : ''}</div>`).join('');
function orderDetailModal(o, onChange) {
  const a = o.address || {};
  const canEdit = EDITABLE.includes(o.status) && o.items.reduce((n, i) => n + i.qty, 0) > 1;
  const reopen = async () => { const fresh = (await api('/api/admin/orders')).find(x => x.id === o.id); closeModal(); if (fresh) orderDetailModal(fresh, onChange); if (onChange) onChange(); };
  openModal(`<div class="modal-head"><h3>Order #${esc(o.id)}</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <p style="margin:0 0 10px">${pill(o.status)} ${pill(o.paymentStatus)} <span style="font-size:12px;color:var(--muted)">${fmtDate(o.createdAt)}</span></p>
      ${(o.items || []).map((i, n) => `<div class="oi-row"><img src="${esc(i.image || '')}" alt="" onerror="this.style.visibility='hidden'"><div><b>${esc(i.name)}</b><small>${i.size ? 'Size ' + esc(i.size) + ' · ' : ''}${i.unit ? esc(i.unitQty || 1) + ' ' + esc(i.unit) + ' · ' : ''}${money(i.priceUSD, o.exchangeRate)} each</small></div><span class="oi-q">× ${i.qty}</span><b class="oi-t">${money(i.priceUSD * i.qty, o.exchangeRate)}</b>${canEdit ? `<button class="btn ghost sm" data-rm="${n}">Remove</button>` : ''}</div>`).join('')}
      ${canEdit ? '<p class="oi-hint">Item out of stock? Press <b>Remove</b>. The total is reduced and, if the customer already paid, a refund for that item is created.</p>' : ''}
      ${refundRows(o) ? `<div class="oi-refs"><b>Changes to this order</b>${refundRows(o)}</div>` : ''}
      <div class="oi-sum"><span>Total${o.shippingUSD ? '' : ' (free delivery)'}</span><b>${money(o.totalUSD, o.exchangeRate)}</b></div>
      <div class="oi-addr"><b>Deliver to</b><br>${esc(a.fullName || '')}<br>${esc(a.line1 || '')}${a.city ? ', ' + esc(a.city) : ''}${a.zone ? ' (' + esc(a.zone) + ')' : ''}<br>📞 ${esc(a.phone || '')}</div>
    </div>`);
  const m = $('#modalRoot .modal-backdrop:last-child');
  $$('[data-rm]', m).forEach(b => b.addEventListener('click', () => {
    const it = o.items[+b.dataset.rm];
    const pm = openModal(`<div class="modal-head"><h3>Remove item</h3><button class="modal-x">✕</button></div>
      <div class="modal-body"><p style="margin-top:0"><b>${esc(it.name)}</b>${it.size ? ' (size ' + esc(it.size) + ')' : ''} · ${money(it.priceUSD, o.exchangeRate)} each</p>
      <div class="field"><label>How many to remove</label><input id="rmQty" type="number" min="1" max="${it.qty}" value="${it.qty}"></div>
      <div class="field"><label>Reason (the customer sees this)</label><select id="rmWhy"><option>Out of stock</option><option>Damaged</option><option>Could not be sourced</option><option>Other</option></select></div>
      <label style="display:flex;gap:8px;align-items:center;margin:6px 0 12px;font-size:14px"><input type="checkbox" id="rmStock"> Put the units back in stock</label>
      <p id="rmPrev" class="oi-hint"></p><div id="rmErr"></div>
      <button class="btn block danger" id="rmGo">Remove and notify customer</button></div>`);
    const prev = () => { const q = Math.max(1, Math.min(it.qty, parseInt($('#rmQty', pm).value, 10) || 1)); const ratio = o.subtotalUSD > 0 ? o.discountUSD / o.subtotalUSD : 0; $('#rmPrev', pm).innerHTML = `The order total drops by about <b>${money(round2(it.priceUSD * q * (1 - ratio)), o.exchangeRate)}</b>. Delivery stays as quoted.`; };
    $('#rmQty', pm).addEventListener('input', prev); prev();
    $('#rmGo', pm).addEventListener('click', async () => {
      const btn = $('#rmGo', pm); btn.disabled = true;
      try {
        await api('/api/admin/orders/' + o.id + '/items/remove', { method: 'POST', body: { index: +b.dataset.rm, qty: +$('#rmQty', pm).value, reason: $('#rmWhy', pm).value, restock: $('#rmStock', pm).checked } });
        toast('Item removed. The customer has been told.'); pm.remove(); await reopen();
      } catch (e) { btn.disabled = false; $('#rmErr', pm).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  }));
  $$('[data-irsent]', m).forEach(b => b.addEventListener('click', () => {
    const pm = openModal(`<div class="modal-head"><h3>Mark refund as sent</h3><button class="modal-x">✕</button></div>
      <div class="modal-body"><div class="field"><label>Refund transaction ID *</label><input id="irRef" maxlength="60" placeholder="e.g. MP240101.1234"></div><div id="irErr"></div><button class="btn block" id="irGo">Mark refund as sent</button></div>`);
    $('#irGo', pm).addEventListener('click', async () => {
      const ref = $('#irRef', pm).value.trim();
      if (ref.length < 3) { $('#irErr', pm).innerHTML = '<div class="error-text">Enter the refund transaction ID.</div>'; return; }
      try { await api('/api/admin/orders/' + o.id + '/item-refunds/' + b.dataset.irsent + '/sent', { method: 'POST', body: { reference: ref } }); toast('Refund marked as sent'); pm.remove(); await reopen(); }
      catch (e) { $('#irErr', pm).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  }));
}
function customerHistoryModal(name, email, orders) {
  const paid = orders.filter(o => o.paymentStatus === 'paid' && o.status !== 'cancelled').reduce((s, o) => s + o.totalUSD, 0);
  const m = openModal(`<div class="modal-head"><h3>${esc(name)}</h3><button class="modal-x">✕</button></div>
    <div class="modal-body"><p style="color:var(--muted);margin:0 0 10px">${esc(email)} · ${orders.length} order${orders.length === 1 ? '' : 's'} · spent ${money(paid)}</p>
    ${orders.length ? orders.map(o => `<details class="oh"><summary><b>#${esc(o.id)}</b> <span>${fmtDay(o.createdAt)}</span> ${pill(o.status)} <b class="oh-t">${money(o.totalUSD, o.exchangeRate)}</b></summary>${itemLines(o)}</details>`).join('') : '<p>No orders yet.</p>'}</div>`);
  return m;
}
function bindAdminLinks(c, orders, users) {
  const all = async () => orders || await api('/api/admin/orders');
  $$('[data-view]', c).forEach(a => a.addEventListener('click', async (e) => {
    e.preventDefault(); const o = (await all()).find(x => x.id === a.dataset.view); if (o) orderDetailModal(o, orders ? () => adminOrders(c) : null);
  }));
  $$('[data-hist]', c).forEach(a => a.addEventListener('click', async (e) => {
    e.preventDefault(); const list = (await all()).filter(x => x.userId === a.dataset.hist);
    const u = users && users.find(x => x.id === a.dataset.hist);
    const f = list[0] || {};
    customerHistoryModal(u ? u.name : f.customerName || 'Customer', u ? u.email : f.customerEmail || '', list);
  }));
}
async function adminOrders(c) {
  const list = await api('/api/admin/orders');
  const filtered = adminOrderFilter === 'all' ? list : list.filter(o => o.status === adminOrderFilter);
  c.innerHTML = `
    <div class="section-head"><div><h2>Orders</h2><p>Fulfilment pipeline · ${list.length} total</p></div></div>
    <div class="filter-tabs">
      ${['all', ...ORDER_FLOW, 'cancelled'].map(s => `<button data-of="${s}" class="${adminOrderFilter === s ? 'on' : ''}">${s === 'all' ? 'All' : ORDER_LABELS[s]}${s !== 'all' ? ' (' + list.filter(o => o.status === s).length + ')' : ' (' + list.length + ')'}</button>`).join('')}
    </div>
    <div class="table-wrap">
      <table class="dtable">
        <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${filtered.length ? filtered.map(o => {
    const pending = o.status === 'cancelled' ? null : (o.payments || []).find(p => ['pending', 'submitted'].includes(p.status) && p.method !== 'monime');   // online (Monime) payments confirm themselves
    const next = NEXT_STATUS[o.status];
    const canRecord = o.paymentStatus !== 'paid' && o.status !== 'cancelled' && o.status !== 'delivered';
    return `<tr>
              <td style="white-space:nowrap"><a href="#" class="lnk" data-view="${esc(o.id)}"><b>#${esc(o.id)}</b></a><br><span style="font-size:12px;color:var(--muted)">${fmtDate(o.createdAt)}</span></td>
              <td>${/deleted\.invalid$/.test(o.customerEmail || '') ? '<span style="color:var(--muted)">Deleted customer</span>' : `<a href="#" class="lnk" data-hist="${esc(o.userId)}">${esc(o.customerName)}</a><br><span style="font-size:12px;color:var(--muted)">${esc(o.customerEmail)}</span>`}</td>
              <td style="white-space:nowrap"><a href="#" class="lnk" data-view="${esc(o.id)}">${o.items.reduce((s, i) => s + i.qty, 0)} item${o.items.reduce((s, i) => s + i.qty, 0) === 1 ? '' : 's'}</a></td>
              <td><b>${money(o.totalUSD, o.exchangeRate)}</b></td>
              <td>${pill(o.paymentStatus)}<br><span style="font-size:12px;color:var(--muted)">${METHOD[o.paymentMethod] ? METHOD[o.paymentMethod].icon + ' ' + METHOD[o.paymentMethod].label : ''}</span></td>
              <td>${pill(o.status)}${o.status === 'delivered' ? `<br><span style="font-size:12px;font-weight:700;color:${o.receivedAt ? 'var(--ok)' : 'var(--muted)'}">${o.receivedAt ? 'Received ✓' : 'Awaiting customer confirmation'}</span>` : ''}${(o.itemRefunds || []).some(r => r.status === 'pending') ? '<br><span style="font-size:12px;font-weight:700;color:var(--danger,#c92a2a)">Item refund due</span>' : ''}${o.refund ? `<br><span style="font-size:12px;color:${o.refund.status === 'sent' ? 'var(--ok)' : 'var(--danger, #c92a2a)'};font-weight:700">${o.refund.status === 'sent' ? 'Refund sent' : 'Refund due ' + fmtDay(o.refund.due)}</span><br><span style="font-size:12px;color:var(--muted)">to ${esc(o.refund.to)}</span>` : ''}</td>
              <td><div class="actions">
                ${o.refund && o.refund.status === 'pending' ? `<button class="btn gold sm" data-refund="${esc(o.id)}">Mark refund sent</button>` : ''}
                ${pending ? `<button class="btn gold sm" data-verify="${esc(o.id)}">Verify payment</button>` : ''}
                ${o.status === 'shipped' ? `<button class="btn ghost sm" data-eta="${esc(o.id)}">Update estimate</button>` : ''}
                ${next && (o.paymentStatus === 'paid' || next !== 'processing') ? `<button class="btn sm" data-adv="${esc(o.id)}" data-next="${next}">${next === 'processing' ? 'Start processing' : next === 'shipped' ? 'Mark shipped' : 'Mark delivered'}</button>` : ''}
                ${canRecord ? `<button class="btn ghost sm" data-record="${esc(o.id)}">Record payment</button>` : ''}
                ${!['delivered', 'cancelled'].includes(o.status) ? `<button class="btn danger sm" data-cancel="${esc(o.id)}">Cancel</button>` : ''}
                ${state.user.adminRole === 'owner' && ['delivered', 'cancelled', 'awaiting_payment'].includes(o.status) ? `<button class="btn ghost sm" data-delorder="${esc(o.id)}" title="Delete this order for good">🗑 Delete</button>` : ''}
              </div></td>
            </tr>`;
  }).join('') : '<tr><td colspan="7" style="text-align:center;padding:34px;color:var(--muted)">No orders in this state.</td></tr>'}
        </tbody>
      </table>
    </div>`;

  $$('[data-of]', c).forEach(b => b.addEventListener('click', () => { adminOrderFilter = b.dataset.of; adminOrders(c); }));
  bindAdminLinks(c, list);
  $$('[data-verify]', c).forEach(b => b.addEventListener('click', () => go('#/admin/payments')));
  const advance = async (id, status, eta) => {
    await api('/api/admin/orders/' + id, { method: 'PUT', body: { status, eta } });
    toast('Order → ' + ORDER_LABELS[status]); adminOrders(c);
  };
  const etaDialog = (title, cta, onSave, o) => {
    const dflt = /freetown/i.test((o.address && o.address.city) || '') ? '1d' : '2-3d';
    const m = openModal(`
      <div class="modal-head"><h3>${title} · #${esc(o.id)}</h3><button class="modal-x">✕</button></div>
      <div class="modal-body">
        <p style="color:var(--ink-2);margin-bottom:12px">When should <b>${esc(o.address.fullName)}</b> expect the package in ${esc(o.address.city || 'their area')}? The customer sees this on their order.</p>
        <div id="etaErr"></div>
        <div class="field"><label>Estimated delivery time</label>
          <select id="etaSel">${ETA_OPTIONS.map(([k, l]) => `<option value="${k}" ${k === dflt ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <button class="btn block" id="etaGo">${cta}</button>
      </div>`);
    $('#etaGo', m).addEventListener('click', async () => {
      try { await onSave($('#etaSel', m).value); closeModal(); } catch (e) { $('#etaErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  };
  $$('[data-adv]', c).forEach(b => b.addEventListener('click', async () => {
    const o = list.find(x => x.id === b.dataset.adv);
    if (b.dataset.next === 'shipped') {
      etaDialog('Mark as shipped', 'Mark shipped & send estimate', (preset) => advance(o.id, 'shipped', { preset }), o);
      return;
    }
    b.disabled = true;
    try { await advance(b.dataset.adv, b.dataset.next); }
    catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
  $$('[data-eta]', c).forEach(b => b.addEventListener('click', () => {
    const o = list.find(x => x.id === b.dataset.eta);
    etaDialog('Update delivery estimate', 'Update estimate', async (preset) => { await api('/api/admin/orders/' + o.id + '/eta', { method: 'PUT', body: { preset } }); toast('Estimate updated'); adminOrders(c); }, o);
  }));
  $$('[data-record]', c).forEach(b => b.addEventListener('click', () => {
    const o = list.find(x => x.id === b.dataset.record);
    const m = openModal(`
      <div class="modal-head"><h3>Record payment · #${esc(o.id)}</h3><button class="modal-x">✕</button></div>
      <div class="modal-body">
        <p style="font-size:14px;color:var(--muted);margin-bottom:14px">Use this for cash collected, POS charges or bank transfers received — the <b>admin-side</b> payment flow.</p>
        <div id="rpErr"></div>
        <div class="field"><label>Amount received (Le)</label><input id="rpAmt" type="number" step="0.01" value="${Math.round(o.totalUSD * o.exchangeRate * 100) / 100}"></div>
        <div class="field"><label>Method</label><select id="rpMethod"><option value="cod">Cash on delivery</option><option value="bank">Bank transfer</option><option value="momo">Mobile money</option><option value="manual">POS / other</option></select></div>
        <div class="field"><label>Note</label><input id="rpNote" placeholder="e.g. Cash collected by rider"></div>
        <button class="btn block" id="rpSave">Record payment</button>
      </div>`);
    $('#rpSave', m).addEventListener('click', async () => {
      const btn = $('#rpSave', m); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await api('/api/admin/payments', { method: 'POST', body: { orderId: o.id, amountUSD: (parseFloat($('#rpAmt', m).value) || 0) / (o.exchangeRate || state.settings.exchangeRate), method: $('#rpMethod', m).value, note: $('#rpNote', m).value } });
        closeModal(); toast('Payment recorded & order marked paid ✅'); adminOrders(c);
      } catch (e) { $('#rpErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; btn.disabled = false; btn.textContent = 'Record payment'; }
    });
  }));
  $$('[data-delorder]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Delete order ' + b.dataset.delorder + '?', 'It is removed for good, together with its payments. Stock goes back to the shelf if it had been reserved. This cannot be undone.', async () => {
      try { await api('/api/admin/orders/' + b.dataset.delorder, { method: 'DELETE' }); toast('Order deleted'); adminOrders(c); }
      catch (e) { toast(e.message); }
    }, true);
  }));
  $$('[data-refund]', c).forEach(b => b.addEventListener('click', () => {
    const o = list.find(x => x.id === b.dataset.refund); if (!o || !o.refund) return;
    const m = openModal(`
      <div class="modal-head"><h3>Refund · #${esc(o.id)}</h3><button class="modal-x">✕</button></div>
      <div class="modal-body">
        <p style="margin-top:0">Send <b>${money(o.refund.amountUSD, o.refund.exchangeRate)}</b> to <b>${esc(o.refund.to)}</b>${o.refund.verified ? '' : '<br><span style="color:var(--danger,#c92a2a)">The payment was never verified. Check it arrived in your account before refunding.</span>'}<br>Due by ${fmtDay(o.refund.due)}. Then enter the transaction ID of your refund. The customer is emailed.</p>
        <div class="field"><label>Refund transaction ID *</label><input id="rfRef" maxlength="60" placeholder="e.g. MP240101.1234"></div>
        <div id="rfErr"></div>
        <button class="btn block" id="rfGo">Mark refund as sent</button>
      </div>`);
    $('#rfGo', m).addEventListener('click', async () => {
      const ref = $('#rfRef', m).value.trim();
      if (ref.length < 3) { $('#rfErr', m).innerHTML = '<div class="error-text">Enter the refund transaction ID.</div>'; return; }
      try { await api('/api/admin/orders/' + o.id + '/refund', { method: 'POST', body: { reference: ref } }); closeModal(); toast('Refund marked as sent'); adminOrders(c); }
      catch (e) { $('#rfErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  }));
  $$('[data-cancel]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Cancel order?', 'Stock goes back to inventory. If the customer paid by mobile money or bank, they are emailed that a refund is coming within 3 working days.', async () => {
      await api('/api/admin/orders/' + b.dataset.cancel, { method: 'PUT', body: { status: 'cancelled' } });
      await refreshProducts(); toast('Order cancelled'); adminOrders(c);
    }, true);
  }));
  guardImages(c);
}

let adminPayFilter = 'open';
async function adminPayments(c) {
  const list = await api('/api/admin/payments');
  const filtered = list.filter(p =>
    adminPayFilter === 'all' ? true :
      adminPayFilter === 'open' ? ['pending', 'submitted'].includes(p.status) : p.status === adminPayFilter);
  c.innerHTML = `
    <div class="section-head"><div><h2>Payments</h2><p>Both flows in one ledger — client-side gateway payments & admin-side verifications</p></div></div>
    <div class="filter-tabs">
      ${[['open', 'Needs action'], ['completed', 'Completed'], ['failed', 'Failed'], ['all', 'All']].map(([k, l]) =>
    `<button data-pf="${k}" class="${adminPayFilter === k ? 'on' : ''}">${l} (${k === 'open' ? list.filter(p => ['pending', 'submitted'].includes(p.status)).length : k === 'all' ? list.length : list.filter(p => p.status === k).length})</button>`).join('')}
    </div>
    <div class="table-wrap">
      <table class="dtable">
        <thead><tr><th>Payment</th><th>Order</th><th>Customer</th><th>Method</th><th>Amount</th><th>Side</th><th>Status</th><th>Reference / note</th><th>Actions</th></tr></thead>
        <tbody>
          ${filtered.length ? filtered.map(p => `<tr>
            <td><b>${esc(p.id)}</b><br><span style="font-size:12px;color:var(--muted)">${fmtDate(p.createdAt)}</span></td>
            <td><a href="#/order/${esc(p.orderId)}">#${esc(p.orderId)}</a><br><span style="font-size:12px;color:var(--muted)">${money(p.orderTotalUSD)}</span></td>
            <td>${esc(p.customerName)}</td>
            <td>${METHOD[p.method] ? METHOD[p.method].icon + ' ' + METHOD[p.method].label : esc(p.method)}</td>
            <td><b>${money(p.amountUSD)}</b></td>
            <td>${pill(p.side)}</td>
            <td>${pill(p.status)}</td>
            <td style="max-width:230px"><span style="font-size:12.5px;color:var(--muted)">${esc(p.reference || '—')}${p.note ? '<br>' + esc(p.note) : ''}</span></td>
            <td><div class="actions">
              ${p.method === 'monime' && p.status === 'pending' ? '<span style="font-size:12.5px;color:var(--muted)">Waiting for the customer to pay online</span>' : ['pending', 'submitted'].includes(p.status) ? `
                <button class="btn sm" data-ok="${esc(p.id)}">✓ Complete</button>
                <button class="btn danger sm" data-no="${esc(p.id)}">✗ Reject</button>` : '<span style="font-size:12.5px;color:var(--muted)">—</span>'}
            </div></td>
          </tr>`).join('') : '<tr><td colspan="9" style="text-align:center;padding:34px;color:var(--muted)">Nothing here 🎉</td></tr>'}
        </tbody>
      </table>
    </div>`;

  $$('[data-pf]', c).forEach(b => b.addEventListener('click', () => { adminPayFilter = b.dataset.pf; adminPayments(c); }));
  $$('[data-ok]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Complete this payment?', 'The order will be marked as paid and move forward in the pipeline.', async () => {
      await api('/api/admin/payments/' + b.dataset.ok, { method: 'POST', body: { action: 'complete', note: 'Verified by admin — ZUPA' } });
      toast('Payment completed ✅'); adminPayments(c);
    });
  }));
  $$('[data-no]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Reject this payment?', 'The payment will be marked failed and the customer notified on the order page.', async () => {
      await api('/api/admin/payments/' + b.dataset.no, { method: 'POST', body: { action: 'fail', note: 'Rejected by admin — could not verify' } });
      toast('Payment rejected', 'warn'); adminPayments(c);
    }, true);
  }));
  guardImages(c);
}

async function adminCustomers(c) {
  const list = await api('/api/admin/users');
  c.innerHTML = `
    <div class="section-head"><div><h2>Customers & users</h2><p>${list.length} registered accounts</p></div></div>
    <div class="table-wrap">
      <table class="dtable">
        <thead><tr><th>Name</th><th>Contact</th><th>Role</th><th>Orders</th><th>Total spend</th><th>Joined</th><th>Actions</th></tr></thead>
        <tbody>
          ${list.map(u => `<tr>
            <td>${u.role === 'customer' ? `<a href="#" class="lnk" data-hist="${esc(u.id)}"><b>${esc(u.name)}</b></a>` : `<b>${esc(u.name)}</b>`}${u.active === false ? ' <span class="tag" style="background:#fdecec;color:#c92a2a">Blocked</span>' : ''}</td>
            <td>${esc(u.email)}<br><span style="font-size:12px;color:var(--muted)">${esc(u.phone || '—')}</span></td>
            <td>${u.role === 'admin' ? '<span class="tag gold">Admin</span>' : '<span class="tag">Customer</span>'}</td>
            <td>${u.role === 'customer' && u.orders ? `<a href="#" class="lnk" data-hist="${esc(u.id)}">${u.orders}</a>` : u.orders}</td>
            <td><b>${money(u.spendUSD)}</b></td>
            <td>${fmtDay(u.createdAt)}</td>
            <td>${u.role === 'customer' ? `<div class="actions">
              <button class="btn ghost sm" data-block="${esc(u.id)}" data-to="${u.active === false ? '0' : '1'}">${u.active === false ? 'Unblock' : 'Block'}</button>
              ${state.user.adminRole === 'owner' ? `<button class="btn danger sm" data-deluser="${esc(u.id)}" data-email="${esc(u.email)}">Delete</button>` : ''}</div>` : ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
  bindAdminLinks(c, null, list);
  $$('[data-block]', c).forEach(b => b.addEventListener('click', async () => {
    try { await api('/api/admin/users/' + b.dataset.block + '/block', { method: 'PUT', body: { blocked: b.dataset.to === '1' } }); toast(b.dataset.to === '1' ? 'Customer blocked' : 'Customer unblocked'); adminCustomers(c); }
    catch (e) { toast(e.message); }
  }));
  $$('[data-deluser]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Delete ' + b.dataset.email + '?', 'The account is closed and personal details are erased. Past orders stay in your records as "Deleted customer". This cannot be undone.', async () => {
      try { await api('/api/admin/users/' + b.dataset.deluser, { method: 'DELETE' }); toast('Customer deleted'); adminCustomers(c); }
      catch (e) { toast(e.message); }
    }, true);
  }));
}

const FB_KIND = { bug: '🐞 Broken', idea: '💡 Idea', confusing: '😕 Confusing', love: '❤️ Love it' };
async function adminFeedback(c) {
  const list = await api('/api/admin/feedback');
  const open = list.filter(f => f.status !== 'done').length;
  c.innerHTML = `
    <div class="section-head"><div><h2>Feedback</h2><p>${open} new · ${list.length} total — sent by testers with the Feedback button</p></div></div>
    ${list.length ? list.map(f => `<div class="panel" style="margin-bottom:12px;${f.status === 'done' ? 'opacity:.6' : ''}">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <b>${FB_KIND[f.kind] || esc(f.kind)}</b><span style="font-size:12.5px;color:var(--muted)">${fmtDate(f.createdAt)}</span></div>
      <p style="white-space:pre-wrap;margin:8px 0">${esc(f.message)}</p>
      <div style="font-size:12.5px;color:var(--muted);line-height:1.6">${f.name ? 'From ' + esc(f.name) + ' · ' : ''}${esc(f.contact || 'no contact given')}<br>Page: ${esc(f.page || '—')}<br>Device: ${esc(f.device || '—')}</div>
      <div class="actions" style="margin-top:10px"><button class="btn ${f.status === 'done' ? 'ghost' : ''} sm" data-fbdone="${esc(f.id)}" data-to="${f.status === 'done' ? 'new' : 'done'}">${f.status === 'done' ? 'Reopen' : '✓ Mark done'}</button>
      <button class="btn danger sm" data-fbdel="${esc(f.id)}">Delete</button></div></div>`).join('')
    : '<div class="empty-state"><div class="big">💬</div><h3>No feedback yet</h3><p>When testers press the Feedback button, their messages appear here (and in your email).</p></div>'}`;
  $$('[data-fbdone]', c).forEach(b => b.addEventListener('click', async () => { await api('/api/admin/feedback/' + b.dataset.fbdone, { method: 'PUT', body: { status: b.dataset.to } }); adminFeedback(c); }));
  $$('[data-fbdel]', c).forEach(b => b.addEventListener('click', async () => { await api('/api/admin/feedback/' + b.dataset.fbdel, { method: 'DELETE' }); adminFeedback(c); }));
}

async function adminAdmins(c) {
  const list = await api('/api/admin/admins');
  const owner = state.user.adminRole === 'owner';
  const audit = owner ? await api('/api/admin/audit') : [];
  c.innerHTML = `
    <div class="section-head"><div><h2>Admins</h2><p>Every admin signs in with their own credentials; each product records who added it.</p></div>
      ${owner ? '<button class="btn" id="addAdmin">＋ Add admin</button>' : ''}</div>
    <div class="table-wrap"><table class="dtable">
      <thead><tr><th>Admin</th><th>Admin ID</th><th>Role</th><th>Products added</th><th>Status</th>${owner ? '<th>Actions</th>' : ''}</tr></thead>
      <tbody>${list.map(a => `<tr>
        <td><b>${esc(a.name)}</b><br><span style="font-size:12px;color:var(--muted)">${esc(a.email)}</span></td>
        <td style="font-size:12.5px">${esc(a.id)}</td>
        <td>${a.adminRole === 'owner' ? '<span class="tag gold">Owner</span>' : '<span class="tag">Admin</span>'}</td>
        <td>${a.products}</td>
        <td>${a.active ? '<span class="tag">Active</span>' : '<span class="tag" style="background:#fdecec;color:var(--red)">Deactivated</span>'}</td>
        ${owner ? `<td><div class="actions">${a.adminRole === 'owner' ? '' : `
          <button class="btn ghost sm" data-reset="${esc(a.id)}">Reset password</button>
          <button class="btn ${a.active ? 'danger' : 'ghost'} sm" data-toggle="${esc(a.id)}" data-active="${a.active ? 1 : 0}">${a.active ? 'Deactivate' : 'Reactivate'}</button>`}</div></td>` : ''}
      </tr>`).join('')}</tbody></table></div>
    ${owner ? `<div class="table-wrap" style="margin-top:18px"><h3>Recent admin activity</h3>
      <table class="dtable"><thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Item</th></tr></thead><tbody>
      ${audit.slice(0, 30).map(a => `<tr><td>${fmtDate(a.at)}</td><td>${esc(a.adminName)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td></tr>`).join('') || '<tr><td colspan="4" style="color:var(--muted)">No activity yet.</td></tr>'}
      </tbody></table></div>` : '<p style="color:var(--muted);margin-top:14px;font-size:14px">Only the store owner can add or deactivate admins.</p>'}`;
  if (!owner) return;
  $('#addAdmin', c).addEventListener('click', () => {
    const m = openModal(`
      <div class="modal-head"><h3>Add admin</h3><button class="modal-x">✕</button></div>
      <div class="modal-body"><div id="aaErr"></div>
        <div class="field"><label>Full name *</label><input id="aaName"></div>
        <div class="field"><label>Email *</label><input id="aaEmail" type="email"></div>
        <div class="field"><label>Temporary password *</label><input id="aaPw" type="text" autocomplete="off"><div class="hint">At least 8 characters. Share it privately; they can change it after signing in.</div></div>
        <button class="btn block" id="aaSave">Create admin</button>
      </div>`);
    $('#aaSave', m).addEventListener('click', async () => {
      try {
        await api('/api/admin/admins', { method: 'POST', body: { name: $('#aaName', m).value, email: $('#aaEmail', m).value, password: $('#aaPw', m).value } });
        closeModal(); toast('Admin created ✅'); adminAdmins(c);
      } catch (e) { $('#aaErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  });
  $$('[data-toggle]', c).forEach(b => b.addEventListener('click', () => {
    const on = b.dataset.active === '1';
    confirmDialog(on ? 'Deactivate this admin?' : 'Reactivate this admin?', on ? 'They will be signed out and unable to sign in. Products they added stay in the store.' : 'They will be able to sign in again.', async () => {
      await api('/api/admin/admins/' + b.dataset.toggle, { method: 'PUT', body: { active: !on } });
      toast(on ? 'Admin deactivated' : 'Admin reactivated'); adminAdmins(c);
    }, on);
  }));
  $$('[data-reset]', c).forEach(b => b.addEventListener('click', () => {
    const m = openModal(`
      <div class="modal-head"><h3>Reset password</h3><button class="modal-x">✕</button></div>
      <div class="modal-body"><div id="rpErr"></div>
        <div class="field"><label>New temporary password</label><input id="rpPw" type="text" autocomplete="off"><div class="hint">They will be signed out everywhere.</div></div>
        <button class="btn block" id="rpSave">Reset password</button></div>`);
    $('#rpSave', m).addEventListener('click', async () => {
      try { await api('/api/admin/admins/' + b.dataset.reset, { method: 'PUT', body: { password: $('#rpPw', m).value } }); closeModal(); toast('Password reset'); }
      catch (e) { $('#rpErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  }));
}

async function adminNotify(c) {
  const [info, prods] = await Promise.all([api('/api/admin/push'), api('/api/products')]);
  c.innerHTML = `
    <div class="section-head"><div><h2>Notify customers</h2><p>Send a message to customers' phones, even when the app is closed. It also appears in their in-app notifications.</p></div></div>
    <div class="admin-grid-2">
      <div class="panel">
        <h3>New message</h3>
        <p class="muted" style="margin:0 0 12px">It will reach about <b>${info.devices}</b> phone${info.devices === 1 ? '' : 's'} that have the app installed and allow notifications.</p>
        <div id="pnErr"></div>
        <div class="field"><label>Quick start <span class="muted">(fills the boxes below; edit as you like)</span></label>
          <div style="display:flex;flex-wrap:wrap;gap:6px" id="pnTpl">
            <button type="button" class="btn ghost sm" data-t="0">Selling fast</button>
            <button type="button" class="btn ghost sm" data-t="1">Price drop</button>
            <button type="button" class="btn ghost sm" data-t="2">New arrivals</button>
            <button type="button" class="btn ghost sm" data-t="3">Flash sale</button>
            <button type="button" class="btn ghost sm" data-t="4">Free delivery</button>
          </div></div>
        <div class="field"><label>Title <span class="muted">(short)</span></label><input id="pnTitle" maxlength="60" placeholder="E.g. A limited-time sale is here!"></div>
        <div class="field"><label>Message</label><textarea id="pnBody" maxlength="180" rows="3" placeholder="E.g. Fresh deals on electronics are waiting for you."></textarea></div>
        <div class="field"><label>Product to show <span class="muted">(optional: adds its picture and opens it)</span></label>
          <select id="pnProd"><option value="">None, open the shop</option>${prods.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></div>
        <button class="btn block" id="pnSend">Send to customers</button>
      </div>
      <div class="panel">
        <h3>Recently sent</h3>
        ${info.log.length ? info.log.map(l => `<div style="padding:10px 0;border-bottom:1px solid var(--line,#eee)"><b>${esc(l.title)}</b><div class="muted" style="font-size:13px">${esc(l.body)}</div><div class="muted" style="font-size:12px;margin-top:2px">${fmtDate(l.at)} · ${esc(l.by)} · ${l.devices} phone${l.devices === 1 ? '' : 's'}${l.product ? ' · ' + esc(l.product) : ''}</div></div>`).join('') : '<p class="muted">Nothing sent yet.</p>'}
        <p class="muted" style="font-size:12px;margin-top:12px">Use this sparingly: a few messages a week keeps customers happy. Customers who switched off deal alerts in their profile are skipped.</p>
      </div>
    </div>`;
  const TPL = [
    { t: 'Selling fast', b: n => `Many shoppers already grabbed ${n || 'this'}. Get yours before it is gone.` },
    { t: 'Your price is ready', b: n => `${n || 'Your favourite item'} just dropped in price. Have a look now.` },
    { t: 'New arrivals are here', b: n => `Fresh finds just landed${n ? ', including ' + n : ''}. Take a look.` },
    { t: 'A limited-time sale is on', b: n => `Quality picks${n ? ' like ' + n : ''} at special prices. Shop before it ends.` },
    { t: 'Free delivery today', b: () => 'Order now and enjoy free delivery on qualifying orders.' }
  ];
  $$('#pnTpl [data-t]', c).forEach(b => b.addEventListener('click', () => {
    const t = TPL[+b.dataset.t], sel = $('#pnProd', c), n = sel.value ? sel.options[sel.selectedIndex].text : '';
    $('#pnTitle', c).value = t.t; $('#pnBody', c).value = t.b(n).slice(0, 180);
  }));
  $('#pnSend', c).addEventListener('click', () => {
    const title = $('#pnTitle', c).value.trim(), body = $('#pnBody', c).value.trim(), productId = $('#pnProd', c).value;
    if (title.length < 3 || body.length < 3) { $('#pnErr', c).innerHTML = '<div class="error-text">Please write a title and a message.</div>'; return; }
    confirmDialog('Send to all customers?', `"${title}" will be sent to ${info.devices} phone${info.devices === 1 ? '' : 's'} now. This cannot be undone.`, async () => {
      try { const r = await api('/api/admin/push/broadcast', { method: 'POST', body: { title, body, productId } }); toast('Sent to ' + r.devices + ' phone' + (r.devices === 1 ? '' : 's')); adminNotify(c); }
      catch (e) { $('#pnErr', c).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  });
}

async function adminCoupons(c) {
  const list = await api('/api/admin/coupons');
  c.innerHTML = `
    <div class="section-head"><div><h2>Coupons</h2><p>Discount codes customers can apply at checkout</p></div></div>
    <div class="admin-grid-2">
      <div class="table-wrap">
        <table class="dtable">
          <thead><tr><th>Code</th><th>Discount</th><th>Status</th><th>Created</th><th>Created by</th><th></th></tr></thead>
          <tbody>
            ${list.map(cp => `<tr>
              <td><b style="font-size:15.5px;letter-spacing:1px">${esc(cp.code)}</b></td>
              <td><b>−${cp.percent}%</b></td>
              <td>${cp.active ? '<span class="pill completed">active</span>' : '<span class="pill cancelled">inactive</span>'}</td>
              <td style="white-space:nowrap">${fmtDay(cp.createdAt)}</td>
              <td>${cp.createdBy ? esc(cp.createdBy) : '<span class="muted">Not recorded</span>'}</td>
              <td style="white-space:nowrap;text-align:right">${cp.active ? `<button class="btn ghost sm" data-dc="${esc(cp.code)}">Deactivate</button> ` : ''}<button class="btn danger sm" data-rm="${esc(cp.code)}" title="Remove coupon" aria-label="Remove coupon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg></button></td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="panel">
        <h3>Create coupon</h3>
        <div id="cpErr"></div>
        <div class="field"><label>Code</label><input id="cpCode" placeholder="E.g. FREETOWN10" style="text-transform:uppercase"></div>
        <div class="field"><label>Discount percent</label><input id="cpPct" type="number" min="1" max="90" value="10"></div>
        <button class="btn block" id="cpAdd">Create coupon</button>
      </div>
    </div>`;
  $('#cpAdd', c).addEventListener('click', async () => {
    const btn = $('#cpAdd', c); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      await api('/api/admin/coupons', { method: 'POST', body: { code: $('#cpCode', c).value, percent: $('#cpPct', c).value } });
      toast('Coupon created'); adminCoupons(c);
    } catch (e) { $('#cpErr', c).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; btn.disabled = false; btn.textContent = 'Create coupon'; }
  });
  $$('[data-dc]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Deactivate coupon?', 'Customers will no longer be able to use ' + b.dataset.dc + '.', async () => {
      await api('/api/admin/coupons/' + b.dataset.dc, { method: 'DELETE' });
      toast('Coupon deactivated'); adminCoupons(c);
    }, true);
  }));
  $$('[data-rm]', c).forEach(b => b.addEventListener('click', () => {
    confirmDialog('Remove coupon?', 'This permanently deletes ' + b.dataset.rm + '. Past orders that used it are not affected.', async () => {
      await api('/api/admin/coupons/' + b.dataset.rm + '/remove', { method: 'DELETE' });
      toast('Coupon removed'); adminCoupons(c);
    }, true);
  }));
}

function drawPayDetails(box) {
  const pd = state.settings.paymentDetails || { bank: {}, momo: [] };
  const b = pd.bank || {};
  const owner = state.user && state.user.adminRole === 'owner';
  const PROVS = ['Orange Money', 'Africell Money', 'QMoney'];
  const mm = (name) => (pd.momo || []).find(m => m.provider === name) || {};
  const dis = owner ? '' : 'disabled';
  box.innerHTML = `
    <h3>Payment details</h3>
    <p style="font-size:13.5px;color:var(--muted);margin-bottom:14px">This is where customers are told to send their money. Check every digit: customers see exactly what you type here. Right now customers can only pay by mobile money, so make sure your mobile money number is filled in. Bank details are kept for older orders and for when cards arrive.</p>
    ${owner ? '' : '<div class="demo-box" style="margin:0 0 14px">🔒 Only the store owner can change payment details.</div>'}
    <div class="form-row">
      <div class="field"><label>Bank name</label><input id="pdBank" value="${esc(b.bankName || '')}" placeholder="e.g. Rokel Commercial Bank" ${dis}></div>
      <div class="field"><label>Branch (optional)</label><input id="pdBranch" value="${esc(b.branch || '')}" ${dis}></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Account name</label><input id="pdAccName" value="${esc(b.accountName || '')}" placeholder="Name on the bank account" ${dis}></div>
      <div class="field"><label>Account number</label><input id="pdAccNo" value="${esc(b.accountNumber || '')}" inputmode="numeric" ${dis}></div>
    </div>
    <h4 style="margin:14px 0 8px">Mobile money numbers</h4>
    ${PROVS.map((n, i) => `
    <div class="form-row">
      <div class="field"><label>${n} number</label><input data-mmnum="${i}" value="${esc(mm(n).number || '')}" type="tel" placeholder="+232 7X XXX XXX" ${dis}></div>
      <div class="field"><label>Registered name</label><input data-mmname="${i}" value="${esc(mm(n).accountName || '')}" ${dis}></div>
    </div>`).join('')}
    ${owner ? '<button class="btn" id="pdSave">Save payment details</button>' : ''}
    <div id="pdMsg"></div>`;
  const save = $('#pdSave', box);
  if (!save) return;
  save.addEventListener('click', () => {
    confirmDialog('Save payment details?', 'Customers will be told to send their money to exactly these details. Please check the numbers once more.', async () => {
      save.disabled = true;
      try {
        const updated = await api('/api/admin/settings', { method: 'PUT', body: { paymentDetails: {
          bank: { bankName: $('#pdBank', box).value, branch: $('#pdBranch', box).value, accountName: $('#pdAccName', box).value, accountNumber: $('#pdAccNo', box).value },
          momo: PROVS.map((n, i) => ({ provider: n, number: $(`[data-mmnum="${i}"]`, box).value, accountName: $(`[data-mmname="${i}"]`, box).value }))
        } } });
        state.settings = updated; toast('Payment details saved'); drawPayDetails(box);
        $('#pdMsg', box).innerHTML = '<div class="ok-text" style="margin-top:12px">Saved. Customers now see these details at checkout.</div>';
      } catch (e) { $('#pdMsg', box).innerHTML = `<div class="error-text" style="margin-top:12px">${esc(e.message)}</div>`; save.disabled = false; }
    });
  });
}

function adminSettings(c) {
  const s = state.settings;
  const sn = s.season || { theme: 'none', enabled: false, start: '', end: '', headline: '', subline: '', couponCode: '', couponPercent: 15, preview: false };
  c.innerHTML = `
    <div class="section-head"><div><h2>Store settings</h2><p>Currency, delivery and merchandising configuration</p></div></div>
    <div class="admin-grid-2">
      <div class="panel">
        <h3>General</h3>
        <div class="field"><label>Store name</label><input id="stName" value="${esc(s.storeName)}"></div>
        <div class="form-row">
          <div class="field"><label>Exchange rate (Le per $1)</label><input id="stRate" type="number" step="0.01" min="0.01" value="${s.exchangeRate}">
            <div class="hint">Not shown to customers while the store is Leones only. Kept so the dollar view can return later.</div></div>
        </div>
        <div class="field"><label>Free delivery for orders over (Le)</label><input id="stFree" type="number" min="0" step="0.01" value="${esc(String(s.freeShippingOverSLE ?? 3500))}">
          <div class="hint">At or above this amount delivery is free everywhere and the delivery-area picker is hidden at checkout. Below it, customers choose an area and pay its fee. Enter 0 to turn free delivery off.</div></div>
        <div class="field"><label>Delivery areas and fees</label>
          <div class="hint" style="margin:0 0 8px">Customers pick their area at checkout and pay that area's fee. The first row is the default.</div>
          <div id="zoneRows"></div>
          <button type="button" class="btn ghost sm" id="zoneAdd" style="margin-top:8px">＋ Add delivery area</button>
        </div>
        <div class="field" id="alertBox"><label>Order alert emails</label>
          <div class="hint" style="margin:0 0 8px">We email you for every new order and every payment a customer submits. Separate up to 3 addresses with commas.</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="alEmail" type="text" placeholder="you@example.com" style="flex:1;min-width:200px">
          <button type="button" class="btn ghost sm" id="alSave">Save</button><button type="button" class="btn ghost sm" id="alTest">Send test email</button></div>
          <div id="alMsg" class="hint" style="margin-top:6px"></div></div>
        <div class="field"><label>Categories (comma separated)</label><input id="stCats" value="${esc(s.categories.join(', '))}"></div>
        <label style="display:flex;gap:10px;align-items:flex-start;margin:4px 0 16px;font-size:14px;cursor:pointer"><input type="checkbox" id="stBeta" ${s.beta === false ? '' : 'checked'} style="margin-top:3px"><span><b>Beta mode</b> — shows a BETA tag and a Feedback button to everyone. Turn it off when you launch.</span></label>
        <button class="btn" id="stSave">Save settings</button>
        <div id="stMsg"></div>
        ${state.user.adminRole === 'owner' ? `<div class="divider" style="border-top:1px solid var(--line);margin:22px 0 16px"></div>
        <h3 style="color:#c92a2a;margin:0 0 6px">Start fresh</h3>
        <p style="font-size:13.5px;color:var(--muted);line-height:1.6;margin:0 0 10px">Before you launch, remove every test order, payment and notification. Products, stock levels and customer accounts are not changed, so check your stock under Products and delete test customers under Customers.</p>
        <button class="btn danger" id="resetBtn">Delete all orders and payments…</button>` : ''}
      </div>
      <div class="panel">
        <h3>Currency preview</h3>
        <div class="kv"><span>Exchange rate</span><b>$1 = Le ${s.exchangeRate}</b></div>
        <div class="kv"><span>Customer view</span><b>Leones (Le) only</b></div>
        <p style="font-size:13.5px;color:var(--muted);margin-top:10px">All prices are shown in Leones (Le). The dollar view is switched off for now.</p>
        <div class="divider" style="border-top:1px solid var(--line);margin:16px 0"></div>
        <h3>How payments work</h3>
        <p style="font-size:13.5px;color:var(--muted);line-height:1.7">
          <b style="color:var(--ink)">Customer:</b> pays your bank account or mobile money number, then submits the transaction ID.<br>
          <b style="color:var(--ink)">You:</b> check it against your bank / wallet statement under <b>Payments</b>, then mark it verified. Nothing is marked paid automatically.
        </p>
      </div>
    </div>
    <div class="panel" style="margin-top:18px" id="seasonPanel">
      <h3>Season</h3>
      <p class="hint" style="margin:0 0 12px">Give the whole store a seasonal look. It switches on and off by itself on the dates you set. The designs are built into the site, so you only choose which one and when.</p>
      <div class="form-row">
        <div class="field"><label>Season theme</label><select id="seTheme"><option value="none">None (normal look)</option>${Object.entries(THEMES).map(([k, t]) => `<option value="${k}" ${sn.theme === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
        <div class="field"><label>Status</label><div id="seStatus" style="padding:11px 0;font-weight:700"></div></div>
      </div>
      <label style="display:flex;gap:10px;align-items:flex-start;margin:0 0 14px;font-size:14px;cursor:pointer"><input type="checkbox" id="seOn" ${sn.enabled ? 'checked' : ''} style="margin-top:3px"><span><b>Turn the season on</b> — customers see it from the start date until the end date.</span></label>
      <div class="form-row">
        <div class="field"><label>Starts</label><input id="seStart" type="date" value="${esc(sn.start || '')}"></div>
        <div class="field"><label>Ends (last day)</label><input id="seEnd" type="date" value="${esc(sn.end || '')}"></div>
      </div>
      <div class="field"><label>Banner headline</label><input id="seHead" maxlength="60" value="${esc(sn.headline || '')}" placeholder="Christmas Sale"></div>
      <div class="field"><label>Banner message</label><input id="seSub" maxlength="140" value="${esc(sn.subline || '')}" placeholder="Gifts for everyone you love, delivered to your door."></div>
      <div class="form-row">
        <div class="field"><label>Sale coupon code (optional)</label><input id="seCode" maxlength="20" value="${esc(sn.couponCode || '')}" placeholder="e.g. XMAS15" style="text-transform:uppercase"></div>
        <div class="field"><label>Discount (%)</label><input id="sePct" type="number" min="1" max="90" value="${esc(String(sn.couponPercent || 15))}"></div>
      </div>
      <div class="hint" style="margin:-4px 0 14px">The coupon is created for you and only works while the season is live. Each customer can use it once. Check your margin first: the discount comes out of your profit, on top of the 1% payment fee and delivery.</div>
      <label style="display:flex;gap:10px;align-items:flex-start;margin:0 0 4px;font-size:14px;cursor:pointer"><input type="checkbox" id="sePrev" ${sn.preview ? 'checked' : ''} style="margin-top:3px"><span><b>Preview for admins</b> — you see the season on the store even before the start date. Customers do not. The coupon stays closed until the season is live.</span></label>
      <button type="button" class="btn" id="seSave" style="margin-top:12px">Save season</button>
      <div class="hint" style="margin-top:6px">This saves all the settings on this page.</div>
    </div>
    <div class="panel" style="margin-top:18px" id="payDetailsPanel"></div>`;
  drawPayDetails($('#payDetailsPanel', c));
  const seStatus = () => {
    const th = $('#seTheme', c).value, on = $('#seOn', c).checked, a = $('#seStart', c).value, b = $('#seEnd', c).value, t = new Date().toISOString().slice(0, 10);
    let txt = 'Off', col = 'var(--muted)';
    if (th !== 'none' && on) {
      if (a && t < a) { txt = 'Scheduled for ' + fmtSeasonEnd(a); col = 'var(--amber)'; }
      else if (b && t > b) { txt = 'Ended'; col = 'var(--muted)'; }
      else { txt = 'Live now'; col = 'var(--ok)'; }
    }
    const el = $('#seStatus', c); el.textContent = txt; el.style.color = col;
  };
  ['#seTheme', '#seOn', '#seStart', '#seEnd'].forEach(id => $(id, c).addEventListener('input', seStatus)); seStatus();
  let zones = (s.deliveryZones && s.deliveryZones.length ? s.deliveryZones : [{ name: 'Freetown', feeSLE: s.shippingFeeSLE, freeOverSLE: s.freeShippingOverSLE }])
    .map(z => ({ name: z.name, feeSLE: z.feeSLE, }));
  const readZones = () => $$('.zone-row', c).map(r => ({ name: $('[data-zn]', r).value, feeSLE: $('[data-zf]', r).value }));
  const drawZones = () => {
    $('#zoneRows', c).innerHTML = `<div class="zone-head"><span>Area</span><span>Fee (Le)</span><span></span></div>` + zones.map((z, i) => `
      <div class="zone-row"><input data-zn value="${esc(z.name)}" placeholder="e.g. Freetown" maxlength="40" aria-label="Area name">
        <input data-zf type="number" min="0" step="0.01" value="${esc(String(z.feeSLE))}" aria-label="Delivery fee in Le">
        ${zones.length > 1 ? `<button type="button" class="trash-btn" data-zdel="${i}" title="Remove area" aria-label="Remove area">🗑</button>` : '<span></span>'}</div>`).join('');
    $$('[data-zdel]', c).forEach(b => b.addEventListener('click', () => { zones = readZones(); zones.splice(+b.dataset.zdel, 1); drawZones(); }));
  };
  drawZones();
  const alMsg = (t, cls) => { $('#alMsg', c).innerHTML = `<span class="${cls || ''}">${esc(t)}</span>`; };
  api('/api/admin/alerts').then(a => {
    $('#alEmail', c).value = a.email || '';
    alMsg(!a.emailConfigured ? 'Email sending is not set up on the server yet, so no alerts can be sent.' : a.sendingTo.length ? 'Alerts go to: ' + a.sendingTo.join(', ') : 'No address yet — add one so you get alerts.', !a.emailConfigured || !a.sendingTo.length ? 'error-text' : 'ok-text');
  }).catch(() => {});
  $('#alSave', c).addEventListener('click', async () => {
    try { const a = await api('/api/admin/alerts', { method: 'PUT', body: { email: $('#alEmail', c).value } }); alMsg(a.sendingTo.length ? 'Saved. Alerts go to: ' + a.sendingTo.join(', ') : 'Saved (no address).', 'ok-text'); }
    catch (e) { alMsg(e.message, 'error-text'); }
  });
  $('#alTest', c).addEventListener('click', async () => {
    const b = $('#alTest', c); b.disabled = true; alMsg('Sending…');
    try { const r = await api('/api/admin/alerts/test', { method: 'POST', body: {} }); alMsg('Test email sent to ' + r.sentTo.join(', ') + '. Check your inbox (and spam).', 'ok-text'); }
    catch (e) { alMsg(e.message, 'error-text'); } finally { b.disabled = false; }
  });
  $('#seSave', c).addEventListener('click', () => $('#stSave', c).click());
  const rst = $('#resetBtn', c);
  if (rst) rst.addEventListener('click', () => {
    const m = openModal(`
      <div class="modal-head"><h3>Delete all orders and payments?</h3><button class="modal-x">✕</button></div>
      <div class="modal-body">
        <p style="margin-top:0">Every order, payment and notification is erased for good. Products, stock levels, customers and settings are kept. <b>This cannot be undone.</b></p>
        <div class="field"><label>Type <b>DELETE</b> to confirm</label><input id="rsTxt" autocomplete="off"></div>
        <div id="rsErr"></div>
        <button class="btn danger block" id="rsGo">Delete everything</button>
      </div>`);
    $('#rsGo', m).addEventListener('click', async () => {
      try { const r = await api('/api/admin/reset-test-data', { method: 'POST', body: { confirm: $('#rsTxt', m).value } }); closeModal(); toast(`Cleared ${r.orders} orders and ${r.payments} payments`); }
      catch (e) { $('#rsErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
    });
  });
  $('#zoneAdd', c).addEventListener('click', () => { zones = readZones(); if (zones.length >= 12) { toast('Maximum 12 areas.', 'warn'); return; } zones.push({ name: '', feeSLE: '' }); drawZones(); });
  $('#stSave', c).addEventListener('click', async () => {
    const btn = $('#stSave', c); btn.disabled = true; btn.textContent = 'Saving…';
    zones = readZones();
    try {
      const updated = await api('/api/admin/settings', {
        method: 'PUT',
        body: {
          storeName: $('#stName', c).value, exchangeRate: $('#stRate', c).value, freeShippingOverSLE: $('#stFree', c).value,
          deliveryZones: zones.map(z => ({ name: z.name, feeSLE: z.feeSLE })),
          categories: $('#stCats', c).value.split(',').map(x => x.trim()).filter(Boolean),
          beta: $('#stBeta', c).checked,
          season: { theme: $('#seTheme', c).value, enabled: $('#seOn', c).checked, start: $('#seStart', c).value, end: $('#seEnd', c).value, headline: $('#seHead', c).value, subline: $('#seSub', c).value, couponCode: $('#seCode', c).value, couponPercent: $('#sePct', c).value, preview: $('#sePrev', c).checked }
        }
      });
      state.settings = updated;
      applySeason();
      syncBeta();
      await refreshProducts();
      $('#stMsg', c).innerHTML = '<div class="ok-text" style="margin-top:12px">Settings saved — storefront prices updated live.</div>';
      toast('Settings saved');
      btn.disabled = false; btn.textContent = 'Save settings';
    } catch (e) {
      $('#stMsg', c).innerHTML = `<div class="error-text" style="margin-top:12px">${esc(e.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Save settings';
    }
  });
}

/* ==================== LEGAL PAGES ==================== */
const SITE_TITLE = document.title;
const CONTACT_EMAIL = 'zupaonlinestore@gmail.com';
const LEGAL_UPDATED = '11 December 2026';
const MAIL = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
const LEGAL = {
  privacy: {
    title: 'Privacy policy',
    html: `
<p>ZUPA is an online store based in Freetown, Sierra Leone. This policy explains what personal information we collect when you use our website or app, why we collect it, and the choices you have. Questions? Email ${MAIL}.</p>

<h2>1. Information we collect</h2>
<ul>
  <li><b>Account details:</b> your name, email address, phone number (optional) and city. Your password is stored only as a one-way hash, so nobody at ZUPA can read it.</li>
  <li><b>Order details:</b> the items you buy, your delivery address and phone number, order notes, order status and delivery tracking updates, prices and the exchange rate used.</li>
  <li><b>Payment details:</b> the payment method, amount, status and a payment reference. You pay on the secure page of our payment provider, Monime. Your mobile money PIN and any card details are entered there, and ZUPA never sees or stores them. We may keep the provider's payment reference and, where we need it to send a refund, the wallet phone number you paid from.</li>
  <li><b>Reviews and wishlist:</b> anything you post as a product review and the products you save.</li>
  <li><b>Security information:</b> your sign-in sessions (kept as hashed tokens) and failed sign-in attempts, so we can protect your account. Our hosting providers may keep routine technical logs.</li>
</ul>

<h2>2. How we use your information</h2>
<ul>
  <li>To create and manage your account and sign you in.</li>
  <li>To process, pack and deliver your orders, verify payments and show you delivery tracking.</li>
  <li>To refund you. When you pay by mobile money we keep the provider and the phone number you paid from, and for bank transfers your transfer reference, so a refund can go back to the same account.</li>
  <li>To send you sign-up verification codes and password-reset codes, and to reply to your questions.</li>
  <li>To keep the store secure, prevent fraud and misuse, and keep records we need for accounting and disputes.</li>
  <li>To understand which products sell well (for example the best-sellers list).</li>
</ul>
<p>We do not sell your personal information, and we do not use advertising or tracking cookies.</p>

<h2>3. Who we share it with</h2>
<ul>
  <li><b>Delivery:</b> riders and delivery staff receive only what they need to deliver your order, such as your name, phone number and address.</li>
  <li><b>Payment:</b> Monime processes your online payment. It receives the order amount and reference and the details you enter on its page.</li>
  <li><b>Service providers</b> that run the store for us: Render (website hosting), Neon (database hosting) and Brevo (sending emails). They may process data on servers outside Sierra Leone, only to provide their service to us.</li>
  <li><b>Authorities</b>, where the law requires it or to protect our rights, customers or the public.</li>
</ul>

<h2>4. Cookies and browser storage</h2>
<p>We do not use advertising or tracking cookies. Your browser's local storage keeps your sign-in, your cart and your currency choice on your own device. Signing out removes your sign-in from that device.</p>

<h2>5. How long we keep it</h2>
<p>We keep your account details while your account is open. Order and payment records are kept for accounting and dispute purposes. If you delete your account, your profile and sign-in are removed and past orders are kept without your personal details.</p>

<h2>6. Your choices</h2>
<ul>
  <li>Update your name, phone and city under <b>Account → Edit profile</b>.</li>
  <li>Change your password, or sign out of all other devices, under <b>Account</b>.</li>
  <li>Delete your account under <b>Account → Delete my account</b>.</li>
  <li>To ask what we hold about you, or to ask for a correction, email ${MAIL}.</li>
</ul>

<h2>7. Security</h2>
<p>We protect your information with measures such as hashed passwords, encrypted connections (HTTPS), limits on repeated sign-in attempts and restricted admin access. No system is completely secure, so please choose a strong password and keep it private.</p>

<h2>8. Children</h2>
<p>ZUPA is not meant for people under 18. If you think a child has given us personal information, email us and we will remove it.</p>

<h2>9. Changes to this policy</h2>
<p>We may update this policy from time to time. The date at the top shows when it last changed. If the changes are important, we will say so on the site.</p>

<h2>10. Contact us</h2>
<p>ZUPA, Freetown, Sierra Leone. Email: ${MAIL}.</p>`
  },
  terms: {
    title: 'Terms of service',
    html: `
<p>These terms apply when you use the ZUPA website or app and when you buy from us. ZUPA is a retailer: we sell our own products directly, and we are not a marketplace. By creating an account or placing an order, you agree to these terms and to our <a href="#/privacy">privacy policy</a>.</p>

<h2>1. Your account</h2>
<ul>
  <li>Give us accurate information and keep it up to date.</li>
  <li>Keep your password secret. You are responsible for what happens on your account.</li>
  <li>We may suspend or close accounts that are used for fraud, abuse or breaking these terms.</li>
</ul>

<h2>2. Products and prices</h2>
<ul>
  <li>All prices are in Leones (Le). The price you see when you place your order is the price you pay.</li>
  <li>Stock is limited. Product photos and descriptions are as accurate as we can make them, but colours and packaging may vary a little.</li>
  <li>If a price is clearly wrong, we may cancel the order and refund anything you paid (see section 7).</li>
</ul>

<h2>3. Orders</h2>
<p>Placing an order is an offer to buy. We accept it when we confirm it, which may be after we verify your payment. Once you have placed an order you cannot cancel it yourself, so please check your items, sizes and delivery details before you confirm. If something is wrong, contact us straight away and we will do our best to help. We may refuse or cancel an order, for example if an item is out of stock, a payment cannot be verified or we suspect fraud. If you have already paid, we will refund you in full, as explained in section 7.</p>

<h2>4. Payment</h2>
<ul>
  <li><b>Online payment:</b> at checkout you are taken to the secure page of our payment provider, Monime, where you pay by mobile money. Your order is confirmed automatically once the payment is confirmed. If you leave or cancel, nothing is charged and your cart is kept.</li>
  <li><b>Pay before we ship.</b> Every order is paid in advance. We do not offer cash on delivery or bank transfer. Card payments will be added when our payment provider enables them, and we will update these terms then.</li>
  <li>Orders that stay unpaid for a reasonable time may be cancelled.</li>
</ul>

<h2>5. Delivery</h2>
<ul>
  <li>We deliver to the areas we serve. The delivery fee is shown before you pay, and estimated delivery times are shown on your order.</li>
  <li>Delivery times are estimates, not guarantees. Delays can happen because of traffic, weather or other things outside our control.</li>
  <li>Please give a complete address and a phone number that you can answer. If we cannot reach you, we may try again or cancel the order.</li>
  <li>You can follow your package on your order page under <b>My Orders</b>.</li>
</ul>

<h2>6. Damaged, faulty or wrong items</h2>
<ul>
  <li>Please check your items when they arrive.</li>
  <li>If an item is damaged, faulty or not what you ordered, email ${MAIL} within 48 hours of delivery with your order number and, if you can, a photo. Please keep the item and its packaging.</li>
  <li>We will then repair, replace or refund the item, as we judge fair. If we refund it, the money goes back the way you paid, within 3 working days of our approval (see section 7).</li>
  <li>Food and other perishable goods cannot be returned unless they arrive spoiled or damaged.</li>
</ul>

<h2>7. Cancellations and refunds</h2>
<ul>
  <li><b>If we cancel your order</b> (for example, an item is out of stock, a price was wrong, or we could not reach you), and you had already paid, we refund everything you paid for that order, including the delivery fee.</li>
  <li><b>Within 3 working days.</b> We send the refund within 3 working days of the day we cancel. Working days are Monday to Friday, not counting Saturdays, Sundays and public holidays in Sierra Leone. Your order page shows the date the refund is due.</li>
  <li><b>The same way you paid.</b> A refund is sent back by the same route it came in. If you paid by <b>mobile money</b>, we refund the same mobile money number you paid from. When card payments are available, a card payment will be refunded to the same card. We cannot refund to a different number, account or card.</li>
  <li><b>Nothing paid, nothing to refund.</b> If an order is cancelled before any payment reached us, there is nothing to refund.</li>
  <li>If you sent a payment that we could not verify before the order was cancelled, we first check that it reached us and then refund it in the same way and in the same time.</li>
  <li>We will email you when the refund is sent. Your bank or mobile money provider may take a little time to show it in your account, and that part is outside our control.</li>
</ul>

<h2>8. Reviews and your conduct</h2>
<ul>
  <li>Reviews must be honest and must not be abusive, unlawful or misleading. We may remove reviews that break this rule.</li>
  <li>Do not use the site for fraud, try to break into accounts or systems, or interfere with how the store works.</li>
</ul>

<h2>9. Our content</h2>
<p>The ZUPA name, logo, website and our own designs, including the TBT (The Bold Tribe) collection, belong to us. Please do not copy or reuse them without our permission.</p>

<h2>10. Our responsibility</h2>
<p>We will do our best to give you a good service. To the extent the law allows, ZUPA is not responsible for indirect or consequential losses, and our total responsibility for any order is limited to the amount you paid for it. Nothing in these terms limits any right you have by law that cannot be limited.</p>

<h2>11. Changes</h2>
<p>We may update these terms. The date at the top shows when they last changed. If you keep using ZUPA after a change, you accept the updated terms.</p>

<h2>12. Governing law and contact</h2>
<p>These terms are governed by the laws of Sierra Leone. Questions or complaints? Email ${MAIL}.</p>`
  }
};
function renderLegal(app, kind) {
  const d = LEGAL[kind];
  document.title = d.title + ' · ZUPA';
  app.innerHTML = `
  <div class="container page">
    <article class="legal">
      <h1>${d.title}</h1>
      <div class="updated">Last updated: ${LEGAL_UPDATED}</div>
      ${d.html}
      <div class="legal-links"><a href="#/privacy">Privacy policy</a><a href="#/terms">Terms of service</a><a href="#/">← Back to the store</a></div>
    </article>
  </div>`;
  window.scrollTo(0, 0);
}

/* ==================== ROUTER ==================== */
function renderForcedPassword(app) {
  app.innerHTML = `<div class="auth-wrap"><div class="auth-card">
    <div style="text-align:center"><div class="vf-ico">${ic('shield', 34)}</div><h1>Secure your admin account</h1>
    <p class="sub">You are still using the starter password. Choose a new one before you manage the store.</p></div>
    ${pwField('fpCur', 'Current (starter) password', { auto: 'current-password' })}
    ${pwField('fpNew', 'New password', { auto: 'new-password', hint: '<div class="pw-meter" id="fpMeter"></div>' })}
    ${pwField('fpNew2', 'Confirm new password', { auto: 'new-password' })}
    <div id="fpErr"></div><button class="btn block lg" id="fpBtn">Save new password</button>
    <p style="text-align:center;margin-top:10px"><button class="link-btn" id="fpOut" type="button">Sign out</button></p></div></div>`;
  wirePw(app); wireStrength($('#fpNew', app), $('#fpMeter', app));
  const fail = (m) => { $('#fpErr', app).innerHTML = `<div class="error-text">${esc(m)}</div>`; };
  $('#fpBtn', app).addEventListener('click', async () => {
    const n = $('#fpNew', app).value; const issue = pwIssue(n); if (issue) return fail(issue);
    if (n !== $('#fpNew2', app).value) return fail('The two passwords do not match.');
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { current: $('#fpCur', app).value, next: n } });
      const { user } = await api('/api/auth/me'); state.user = user; syncHeader(); toast('Password updated. Thank you!'); route();
    } catch (e) { fail(e.message); }
  });
  $('#fpOut', app).addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ } try { if (sessionStorage.getItem('lm_token')) sessionStorage.removeItem('lm_token'); else localStorage.removeItem('lm_token'); } catch { /* ignore */ } state.user = null; syncHeader(); go('#/'); });
}
// Back arrow under the header on inner pages. It goes back one step in the site; if the page was opened directly it goes to a sensible parent.
function updateBack(root, parts, params) {
  document.body.classList.toggle('in-admin', root === 'admin');   // no snow or lights inside the admin area
  const bar = $('#backBar'); if (!bar) return;
  updateBack.count = (updateBack.count || 0) + 1;
  const tabRoots = ['home', 'categories', 'deals'];
  const show = !tabRoots.includes(root) && !(root === 'shop' && ![...params.keys()].length) && !(root === 'admin' && (!parts[1] || parts[1] === 'dashboard')) && !(state.user && state.user.mustChangePassword);
  bar.hidden = !show;
  const parent = root === 'admin' ? '#/admin' : root === 'order' ? '#/orders' : root === 'product' || root === 'shop' ? '#/shop' : '#/';
  bar.dataset.parent = parent; bar.dataset.hops = String(updateBack.count);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('#backBtn'); if (!b) return;
  const bar = $('#backBar');
  if (Number(bar.dataset.hops || 1) > 1) history.back(); else location.hash = bar.dataset.parent || '#/';
});

async function route() {
  if (!state.settingsLoaded && await loadSettings()) syncHeader();   // recover after a network glitch at start-up
  try { const f = sessionStorage.getItem('zupa_flash'); if (f) { sessionStorage.removeItem('zupa_flash'); setTimeout(() => toast(f), 300); } } catch { /* ignore */ }
  const raw = (location.hash || '#/').replace(/^#\/?/, '');
  const [pathPart, qs] = raw.split('?');
  const newPage = pathPart !== route.last;   // new screen => start at the top (filters on the same screen keep their place)
  route.last = pathPart;
  if (newPage) window.scrollTo(0, 0);
  const parts = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(qs || '');
  const root = parts[0] || 'home';

  $$('#mainNav a').forEach(a => a.classList.toggle('active', a.dataset.nav === root || (root === 'home' && a.dataset.nav === '')));

  const app = $('#app');
  document.title = SITE_TITLE;
  updateBack(root, parts, params);
  document.body.classList.toggle('hide-tabs', ['product', 'checkout', 'admin', 'login', 'register'].includes(root));
  renderTabbar(root);
  if (state.user && state.user.mustChangePassword) { renderForcedPassword(app); return; }
  if (isAdmin() && ['cart', 'checkout', 'orders', 'wishlist'].includes(root)) { go('#/admin'); return; }
  try {
    if (root === 'home') await renderHome(app);
    else if (root === 'shop') await renderShop(app, params);
    else if (root === 'categories') await renderCategories(app);
    else if (root === 'deals') await renderDeals(app);
    else if (root === 'product') await renderProduct(app, parts[1]);
    else if (root === 'cart') renderCart(app);
    else if (root === 'checkout') await renderCheckout(app);
    else if (root === 'order') await renderOrder(app, parts[1], params);
    else if (root === 'orders') await renderOrders(app);
    else if (root === 'wishlist') await renderWishlist(app);
    else if (root === 'login') renderLogin(app, params, 'login');
    else if (root === 'register') renderLogin(app, params, 'register');
    else if (root === 'privacy' || root === 'terms') renderLegal(app, root);
    else if (root === 'admin') await renderAdmin(app, parts[1] || 'dashboard');
    else {
      app.innerHTML = `<div class="container page"><div class="empty-state"><div class="big">🧭</div><h3>Page not found</h3><p>The page you're looking for doesn't exist.</p><a class="btn" href="#/">Back home</a></div></div>`;
    }
  } catch (e) {
    app.innerHTML = `<div class="container page"><div class="empty-state"><div class="big">⚠️</div><h3>Something went wrong</h3><p>${esc(e.message)}</p><a class="btn" href="#/">Back home</a></div></div>`;
  }
  if (newPage) window.scrollTo(0, 0);
  guardImages(app);
  renderTabbar(root);   // products are loaded now, so the Deals tab can show or hide
}

/* ==================== GLOBAL EVENTS + BOOT ==================== */
function changePasswordDialog() {
  const m = openModal(`
    <div class="modal-head"><h3>Change password</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <div id="cpErr"></div>
      ${pwField('cpCur', 'Current password')}
      ${pwField('cpNew', 'New password', { auto: 'new-password', hint: '<div class="pw-meter" id="cpMeter"></div>' })}
      <p style="font-size:12.5px;color:var(--muted);margin:-4px 0 12px">Other devices will be signed out.</p>
      <button class="btn block" id="cpSave">Update password</button>
    </div>`);
  wirePw(m); wireStrength($('#cpNew', m), $('#cpMeter', m));
  const save = async () => {
    const issue = pwIssue($('#cpNew', m).value);
    if (issue) { $('#cpErr', m).innerHTML = `<div class="error-text">${issue}</div>`; return; }
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { current: $('#cpCur', m).value, next: $('#cpNew', m).value } });
      closeModal(); toast('Password updated ✅');
    } catch (e) { $('#cpErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
  };
  $('#cpSave', m).addEventListener('click', save); onEnter(m, save);
}
function editProfileDialog() {
  const u = state.user;
  const m = openModal(`
    <div class="modal-head"><h3>Edit profile</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <div id="epErr"></div>
      <div class="field"><label>Full name</label><input id="epName" value="${esc(u.name)}" autocomplete="name"></div>
      <div class="field"><label>Email</label><input value="${esc(u.email)}" disabled><div class="hint">Email cannot be changed.</div></div>
      <div class="field"><label>Phone</label><input id="epPhone" type="tel" value="${esc(u.phone || '')}" autocomplete="tel"></div>
      <div class="field"><label>City</label><input id="epCity" value="${esc(u.city || '')}"></div>
      <label style="display:flex;gap:10px;align-items:flex-start;margin:4px 0 14px;font-size:14px;cursor:pointer"><input type="checkbox" id="epDeals" ${u.notifyDeals === false ? '' : 'checked'} style="margin-top:3px"><span>Tell me when products I bought or looked at go on sale</span></label>
      <button class="btn block" id="epSave">Save changes</button>
    </div>`);
  $('#epSave', m).addEventListener('click', async () => {
    try {
      const { user } = await api('/api/auth/profile', { method: 'PUT', body: { name: $('#epName', m).value, phone: $('#epPhone', m).value, city: $('#epCity', m).value, avatar: '', notifyDeals: $('#epDeals', m).checked } });
      state.user = user; syncHeader(); closeModal(); toast('Profile updated ✅');
    } catch (e) { $('#epErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
  });
}
function deleteAccountDialog() {
  const m = openModal(`
    <div class="modal-head"><h3>Delete account</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <p style="color:var(--ink-2);margin-bottom:12px">This permanently removes your profile and sign-in. Past orders are kept by the store for its records without your personal details. This cannot be undone.</p>
      <div id="daErr"></div>
      ${pwField('daPw', 'Enter your password to confirm')}
      <button class="btn danger block" id="daGo">Delete my account</button>
    </div>`);
  wirePw(m);
  $('#daGo', m).addEventListener('click', async () => {
    try {
      await api('/api/auth/account', { method: 'DELETE', body: { password: $('#daPw', m).value } });
      try { if (sessionStorage.getItem('lm_token')) sessionStorage.removeItem('lm_token'); else localStorage.removeItem('lm_token'); } catch { /* ignore */ }
    state.user = null; syncHeader(); closeModal(); toast('Your account has been deleted'); go('#/');
    } catch (e) { $('#daErr', m).innerHTML = `<div class="error-text">${esc(e.message)}</div>`; }
  });
}
function accountMenu() {
  if (!state.user) { go('#/login'); return; }
  const u = state.user;
  const m = openModal(`
    <div class="modal-head"><h3>My account</h3><button class="modal-x">✕</button></div>
    <div class="modal-body">
      <div style="display:flex;gap:14px;align-items:center;margin-bottom:18px">
        <div style="width:54px;height:54px;border-radius:50%;background:var(--brand-l);color:var(--brand-d);font-weight:800;font-size:22px;display:flex;align-items:center;justify-content:center">${esc(u.name[0].toUpperCase())}</div>
        <div><b style="font-size:16.5px">${esc(u.name)}</b><div style="font-size:13.5px;color:var(--muted)">${esc(u.email)}</div>
        <div>${u.role === 'admin' ? '<span class="tag gold">Administrator</span>' : '<span class="tag">Customer</span>'}</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:9px">
        ${u.role === 'admin' ? '<a class="btn ghost block" href="#/admin" id="admin">📊 Admin dashboard</a>' : `<a class="btn ghost block" href="#/orders" id="amOrders">📦 My orders</a>
        <a class="btn ghost block" href="#/wishlist" id="amWish">♥ Wishlist</a>`}
        <button class="btn ghost block" id="amEdit">✏️ Edit profile</button>
        <button class="btn ghost block" id="amPw">🔑 Change password</button>
        <button class="btn ghost block" id="amAll">🔒 Sign out of all other devices</button>
        <button class="btn danger block" id="amOut">Sign out</button>
        ${u.role === 'admin' ? '' : '<button class="link-btn" id="amDel" style="margin-top:4px;color:var(--red)">Delete my account</button>'}
      </div>
    </div>`);
  $$('.modal a', m).forEach(a => a.addEventListener('click', () => m.remove()));
  $('#amPw', m).addEventListener('click', () => { m.remove(); changePasswordDialog(); });
  $('#amEdit', m).addEventListener('click', () => { m.remove(); editProfileDialog(); });
  $('#amAll', m).addEventListener('click', async () => { try { await api('/api/auth/logout-all', { method: 'POST' }); toast('Signed out of all other devices ✅'); } catch (e) { toast(e.message, 'warn'); } });
  if ($('#amDel', m)) $('#amDel', m).addEventListener('click', () => { m.remove(); deleteAccountDialog(); });
  $('#amOut', m).addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    try { if (sessionStorage.getItem('lm_token')) sessionStorage.removeItem('lm_token'); else localStorage.removeItem('lm_token'); } catch { /* ignore */ }
    state.user = null; syncHeader(); closeModal();
    toast('Signed out');
    go('#/');
  });
}

try { history.scrollRestoration = 'manual'; } catch { /* ignore */ }
window.addEventListener('hashchange', route);
// Store settings (rate, free-delivery limit, categories). Retried, because a weak connection must never leave placeholder numbers on screen.
async function loadSettings() {
  for (let i = 0; i < 3 && !state.settingsLoaded; i++) {
    try { state.settings = await api('/api/settings'); state.settingsLoaded = true; }
    catch { await new Promise(r => setTimeout(r, 800 * (i + 1))); }
  }
  return !!state.settingsLoaded;
}
async function boot() {
  $('#year').textContent = new Date().getFullYear();

  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    shopState.q = $('#searchInput').value.trim();
    if (shopState.q) fetch('/api/search-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ term: shopState.q }) }).catch(() => {});
    shopState.category = '';
    go(shopHash());
  });
  $('#hamburgerBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#mainNav').classList.toggle('open'); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.header')) $('#mainNav').classList.remove('open'); });
  $('#userBtn').addEventListener('click', accountMenu);
  $('#mainNav').addEventListener('click', () => $('#mainNav').classList.remove('open'));

  if (!location.hash) location.hash = '#/';
  await loadSettings();
  try {
    const { user } = await api('/api/auth/me');
    state.user = user;
  } catch { state.user = null; }
  await refreshProducts();
  syncHeader();
  await route();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
