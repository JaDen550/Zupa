/* ZUPA mailer — sends email through a provider's web API (works on free hosts that block SMTP).
   Pick ONE provider by setting its key in .env (local) or in Render's Environment settings:
     RESEND_API_KEY   (+ MAIL_FROM)   https://resend.com   — needs a verified domain to email customers
     BREVO_API_KEY    (+ MAIL_FROM)   https://brevo.com    — lets you verify a single sender address instead
   MAIL_FROM looks like:  ZUPA <orders@yourdomain.com>   (for Brevo: the sender address you verified)
   With no key set, nothing is sent and the caller falls back to printing in the server log. */
const configured = () => !!(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY);

function parseFrom(from) {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/.exec(from || '');
  return m ? { name: (m[1] || 'ZUPA').trim() || 'ZUPA', email: m[2].trim() } : { name: 'ZUPA', email: String(from || '').trim() };
}

async function sendMail({ to, subject, text, html }) {
  const from = process.env.MAIL_FROM;
  if (!from) throw new Error('MAIL_FROM is not set');
  let res;
  if (process.env.RESEND_API_KEY) {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text, html })
    });
  } else if (process.env.BREVO_API_KEY) {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email: to }], subject, textContent: text, htmlContent: html })
    });
  } else throw new Error('No email provider key is set');
  if (!res.ok) {
    let detail = ''; try { detail = (await res.text()).slice(0, 200); } catch { /* ignore */ }
    throw new Error('Email provider answered ' + res.status + ' ' + detail);
  }
  return true;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function resetEmail(name, code) {
  const text = `Hi ${name || 'there'},\n\nYour ZUPA password reset code is ${code}.\nIt works for 15 minutes. If you did not ask for it, ignore this email: your password has not changed.\n\nZUPA - Your everyday shopping destination.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#2b2b2b">
  ${logoHead()}
  <p>Hi ${esc(name || 'there')},</p>
  <p>Your password reset code is:</p>
  <p style="font-size:32px;letter-spacing:6px;font-weight:700;background:#fff4e6;padding:14px 18px;border-radius:10px;display:inline-block;margin:6px 0">${esc(code)}</p>
  <p>It works for <b>15 minutes</b>. If you did not ask for this, ignore this email: your password has not changed.</p>
  <p style="color:#888;font-size:12px">ZUPA - Your everyday shopping destination.</p></div>`;
  return { subject: 'Your ZUPA password reset code', text, html };
}

function verifyEmail(name, code) {
  const text = `Hi ${name || 'there'},\n\nWelcome to ZUPA! Your verification code is ${code}.\nIt works for 15 minutes. If you did not sign up, ignore this email.\n\nZUPA - Your everyday shopping destination.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#2b2b2b">
  ${logoHead()}
  <p>Hi ${esc(name || 'there')},</p>
  <p>Welcome to ZUPA! Enter this code to finish creating your account:</p>
  <p style="font-size:32px;letter-spacing:6px;font-weight:700;background:#fff4e6;padding:14px 18px;border-radius:10px;display:inline-block;margin:6px 0">${esc(code)}</p>
  <p>It works for <b>15 minutes</b>. If you did not sign up, ignore this email and nothing will be created.</p>
  <p style="color:#888;font-size:12px">ZUPA - Your everyday shopping destination.</p></div>`;
  return { subject: 'Your ZUPA verification code', text, html };
}

/* ---- order / payment notification emails ---- */
const le = (usd, rate) => 'Le ' + (Math.round(usd * rate * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const METHOD = { monime: 'Card / mobile money (Monime)', momo: 'Mobile money', bank: 'Bank transfer', cod: 'Cash on delivery' };
function itemLines(o) {
  return (o.items || []).map((i) => `${i.qty} x ${i.name}${i.size ? ' (' + i.size + ')' : ''}${i.unit ? ' [' + i.unit + ' of ' + (i.unitQty || 1) + ']' : ''} - ${le(i.priceUSD * i.qty, o.exchangeRate)}`);
}
function orderBlock(o) {
  const a = o.address || {}, r = o.exchangeRate;
  const lines = itemLines(o);
  const text = [...lines, '',
    `Subtotal: ${le(o.subtotalUSD, r)}`, ...(o.discountUSD ? [`Discount: -${le(o.discountUSD, r)}`] : []),
    `Delivery: ${o.shippingUSD ? le(o.shippingUSD, r) : 'FREE'}`, `TOTAL: ${le(o.totalUSD, r)}`, '',
    `Payment: ${METHOD[o.paymentMethod] || o.paymentMethod}`,
    `Deliver to: ${a.fullName}, ${a.phone}`, `${a.line1}, ${a.city}${a.region ? ', ' + a.region : ''}${a.zone ? ' (' + a.zone + ')' : ''}`,
    ...(o.notes ? ['Note: ' + o.notes] : [])].join('\n');
  const html = `<ul style="padding-left:18px;margin:8px 0">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
  <p style="margin:6px 0">Subtotal: ${esc(le(o.subtotalUSD, r))}${o.discountUSD ? `<br>Discount: -${esc(le(o.discountUSD, r))}` : ''}<br>Delivery: ${o.shippingUSD ? esc(le(o.shippingUSD, r)) : 'FREE'}<br><b style="font-size:17px">Total: ${esc(le(o.totalUSD, r))}</b></p>
  <p style="margin:6px 0">Payment: <b>${esc(METHOD[o.paymentMethod] || o.paymentMethod)}</b><br>Deliver to: ${esc(a.fullName)}, ${esc(a.phone)}<br>${esc(a.line1)}, ${esc(a.city)}${a.region ? ', ' + esc(a.region) : ''}${a.zone ? ' (' + esc(a.zone) + ')' : ''}${o.notes ? '<br>Note: ' + esc(o.notes) : ''}</p>`;
  return { text, html };
}
const siteUrl = () => String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || 'https://zupa-dk45.onrender.com').replace(/\/+$/, '');
const logoHead = () => `<table role="presentation" style="margin:0 0 14px"><tr><td style="padding-right:10px"><img src="${siteUrl()}/logo.png" width="44" height="44" alt="ZUPA" style="display:block;border:0"></td><td style="font-size:24px;font-weight:700;color:#e8590c">ZUPA</td></tr></table>`;
const wrap = (inner) => `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#2b2b2b">${logoHead()}${inner}<p style="color:#888;font-size:12px;margin-top:18px">ZUPA - Your everyday shopping destination.</p></div>`;

function newOrderAlert(o, customer) {
  const b = orderBlock(o);
  const subject = `New order ${o.id} - ${le(o.totalUSD, o.exchangeRate)} (${METHOD[o.paymentMethod] || o.paymentMethod})`;
  const text = `New order ${o.id} from ${customer || o.address.fullName}\n\n${b.text}\n\nOpen Admin > Orders to process it.`;
  return { subject, text, html: wrap(`<h3 style="margin:0 0 6px">New order ${esc(o.id)}</h3><p style="margin:0 0 6px">From <b>${esc(customer || o.address.fullName)}</b></p>${b.html}<p>Open <b>Admin &gt; Orders</b> to process it.</p>`) };
}
function paymentSubmittedAlert(o, pay) {
  const amt = le(pay.amountUSD, pay.exchangeRate || o.exchangeRate);
  const subject = `Payment to verify: ${amt} for order ${o.id}`;
  const text = `A customer says they have paid ${amt} for order ${o.id}.\nMethod: ${METHOD[pay.method] || pay.method}\nTransaction ID: ${pay.reference}\n${pay.note}\n\nCheck it against your bank / wallet statement, then mark it verified in Admin > Payments. Nothing is marked paid automatically.`;
  return { subject, text, html: wrap(`<h3 style="margin:0 0 6px">Payment to verify</h3><p>A customer says they have paid <b>${esc(amt)}</b> for order <b>${esc(o.id)}</b>.</p><p>Method: ${esc(METHOD[pay.method] || pay.method)}<br>Transaction ID: <b>${esc(pay.reference)}</b><br>${esc(pay.note)}</p><p>Check it against your bank / wallet statement, then mark it verified in <b>Admin &gt; Payments</b>. Nothing is marked paid automatically.</p>`) };
}
function orderConfirmation(o, name) {
  const b = orderBlock(o);
  const next = o.paymentMethod === 'cod' ? 'You will pay cash when your order is delivered.' : 'Please send the total to our mobile money number, then enter your transaction ID on your order page. We verify it and your order moves forward.';
  const subject = `Your ZUPA order ${o.id}`;
  const text = `Hi ${name || 'there'},\n\nThank you for your order ${o.id}.\n\n${b.text}\n\n${next}\n\nZUPA - Your everyday shopping destination.`;
  return { subject, text, html: wrap(`<p>Hi ${esc(name || 'there')},</p><p>Thank you for your order <b>${esc(o.id)}</b>.</p>${b.html}<p>${esc(next)}</p>`) };
}
function etaText(o) {
  if (!o.eta || !o.eta.from || !o.eta.to) return '';
  const d = (x) => new Date(x).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Freetown' });
  const a = d(o.eta.from), b = d(o.eta.to);
  return ' Expected delivery: ' + (a === b ? a : a + ' to ' + b) + '.';
}
const dayText = (x) => new Date(x).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Freetown' });
function cancelMsg(o) {
  const r = o.refund;
  if (!r) {
    // Cash on delivery (older orders) or an order nothing was paid for: there is nothing to refund.
    if (o.paymentMethod === 'cod' || o.paymentStatus !== 'paid') return `Your order ${o.id} has been cancelled by the store. No payment was received for it, so there is nothing to refund. If you did send money, please reply with your transaction ID and we will sort it out. We are sorry for the trouble.`;
    return `Your order ${o.id} has been cancelled by the store. Please contact us about your refund. We are sorry for the trouble.`;
  }
  return `Your order ${o.id} has been cancelled by the store, and we are sorry for the trouble. Your payment of ${le(r.amountUSD, r.exchangeRate)} will be refunded within 3 working days (by ${dayText(r.due)}), the same way it reached us: to ${r.to}. We will email you again when the refund has been sent.`;
}
function orderStatusEmail(o, name, kind) {
  const b = orderBlock(o);
  const a = o.address || {};
  const T = {
    processing: {
      subject: `Your ZUPA order ${o.id} is being processed`,
      head: 'Your order is being processed',
      msg: `Good news - we have received everything and are now packing your order ${o.id}. We will email you again when it is delivered.`
    },
    shipped: {
      subject: `Your ZUPA order ${o.id} is on its way`,
      head: 'Your order is on its way',
      msg: `Your order ${o.id} has been handed to our delivery rider and is on its way to ${a.line1 || 'your address'}${a.city ? ', ' + a.city : ''}.${etaText(o)} Please keep your phone close so the rider can reach you.`
    },
    cancelled: {
      subject: `Your ZUPA order ${o.id} was cancelled`,
      head: 'Your order was cancelled',
      msg: cancelMsg(o)
    },
    refunded: {
      subject: `Your ZUPA refund for order ${o.id} has been sent`,
      head: 'Your refund has been sent',
      msg: `We have sent your refund of ${o.refund ? le(o.refund.amountUSD, o.refund.exchangeRate) : ''} for order ${o.id} to ${o.refund ? o.refund.to : 'your account'}${o.refund && o.refund.sentRef ? ' (transaction ID ' + o.refund.sentRef + ')' : ''}. It can take a little time to show in your account. If you do not see it, please contact us.`
    },
    delivered: {
      subject: `Your ZUPA order ${o.id} has been delivered`,
      head: 'Your order has been delivered',
      msg: `Your order ${o.id} was marked as delivered to ${a.line1 || 'your address'}${a.city ? ', ' + a.city : ''}. Thank you for shopping with ZUPA! If anything is not right, please contact us and we will help.`
    }
  }[kind];
  const text = `Hi ${name || 'there'},\n\n${T.msg}\n\n${b.text}\n\nZUPA - Your everyday shopping destination.`;
  return { subject: T.subject, text, html: wrap(`<h3 style="margin:0 0 6px">${esc(T.head)}</h3><p>Hi ${esc(name || 'there')},</p><p>${esc(T.msg)}</p>${b.html}`) };
}
function paymentReceivedAlert(o, pay) {
  const amt = le(pay.amountUSD, pay.exchangeRate || o.exchangeRate);
  const subject = `Payment received: ${amt} for order ${o.id}`;
  const text = `Monime confirmed an online payment of ${amt} for order ${o.id}.\nReference: ${pay.reference}\n\nThe order is marked paid. You can start packing it.`;
  return { subject, text, html: wrap(`<h3 style="margin:0 0 6px">Payment received</h3><p>${esc(text).replace(/\n/g, '<br>')}</p>`) };
}
function itemChangeEmail(o, name, r, kind) {
  const what = `${r.qty > 1 ? r.qty + ' × ' : ''}${r.name}${r.size ? ' (size ' + r.size + ')' : ''}`;
  let head, msg;
  if (kind === 'sent') {
    head = 'Your refund has been sent';
    msg = `We have sent ${le(r.amountUSD, r.exchangeRate)} to ${r.to}${r.sentRef ? ' (transaction ID ' + r.sentRef + ')' : ''} for the item we removed from order ${o.id}. It can take a little time to show in your account.`;
  } else {
    head = 'We had to change your order';
    msg = `We are sorry: ${what} is no longer available (${String(r.reason || 'out of stock').toLowerCase()}), so we have taken it off order ${o.id}. ` +
      (r.status === 'pending' ? `You will get ${le(r.amountUSD, r.exchangeRate)} back within 3 working days (by ${dayText(r.due)}), the same way you paid: to ${r.to}. We will email you again when it is sent. ` : 'You have not paid for it, so nothing needs to be refunded. ') +
      'The rest of your order is still on its way to being packed.';
  }
  const b = orderBlock(o);
  const subject = kind === 'sent' ? `Your ZUPA refund for order ${o.id} has been sent` : `An item was removed from your ZUPA order ${o.id}`;
  return { subject, text: `Hi ${name || 'there'},\n\n${msg}\n\n${b.text}\n\nZUPA - Your everyday shopping destination.`, html: wrap(`<h3 style="margin:0 0 6px">${esc(head)}</h3><p>Hi ${esc(name || 'there')},</p><p>${esc(msg)}</p>${b.html}`) };
}
function receiveReminderEmail(o, name) {
  const link = `${siteUrl()}/#/order/${encodeURIComponent(o.id)}`;
  const subject = `Did your ZUPA order ${o.id} arrive?`;
  const text = `Hi ${name || 'there'},\n\nYour order ${o.id} was delivered yesterday. Please open your order and tap "Received" so we know it reached you safely:\n${link}\n\nIf something is wrong with your order, reply to this email and we will help.\n\nZUPA - Your everyday shopping destination.`;
  const html = wrap(`<h3 style="margin:0 0 6px">Did your order arrive?</h3><p>Hi ${esc(name || 'there')},</p><p>Your order <b>${esc(o.id)}</b> was delivered yesterday. Please tap the button below and press <b>Received</b> so we know it reached you safely.</p><p style="margin:18px 0"><a href="${esc(link)}" style="background:#e8590c;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block">Open my order</a></p><p style="color:#666;font-size:13px">If something is wrong with your order, reply to this email and we will help.</p>`);
  return { subject, text, html };
}
const KIND = { bug: 'Something is broken', idea: 'Idea', confusing: 'Confusing', love: 'Love it' };
function feedbackAlert(f) {
  const subject = `ZUPA feedback: ${KIND[f.kind] || f.kind}`;
  const meta = [f.name && `From: ${f.name}`, f.contact && `Contact: ${f.contact}`, f.page && `Page: ${f.page}`, f.device && `Device: ${f.device}`].filter(Boolean);
  const text = `${KIND[f.kind] || f.kind}\n\n${f.message}\n\n${meta.join('\n')}\n\nSee all feedback in Admin > Feedback.`;
  return { subject, text, html: wrap(`<h3 style="margin:0 0 6px">${esc(KIND[f.kind] || f.kind)}</h3><p style="white-space:pre-wrap">${esc(f.message)}</p><p style="color:#666;font-size:13px">${meta.map(esc).join('<br>')}</p><p>See all feedback in <b>Admin &gt; Feedback</b>.</p>`) };
}
function testEmail() {
  return { subject: 'ZUPA test email', text: 'This is a test. Order alerts will arrive at this address.', html: wrap('<p>This is a test. Order alerts will arrive at this address.</p>') };
}

module.exports = { configured, sendMail, resetEmail, verifyEmail, parseFrom, newOrderAlert, paymentSubmittedAlert, orderConfirmation, orderStatusEmail, itemChangeEmail, paymentReceivedAlert, receiveReminderEmail, feedbackAlert, testEmail };
