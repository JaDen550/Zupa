import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { C, R, METHOD } from '../lib/theme';
import { unitNote } from '../lib/format';
import { ErrorBox, Field, Loading, Page, Row } from '../components/ui';
import { TransferModal } from '../components/PaymentModals';


const REGIONS = ['Western Area Urban', 'Western Area Rural', 'Northern Province', 'North West Province', 'Southern Province', 'Eastern Province'];

/** One collapsible checkout step: number/tick, title, a one-line summary when closed, chevron. */
function Section({ n, title, summary, done, open, onToggle, children }) {
  return (
    <View style={{ backgroundColor: '#fff', borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, marginBottom: 8 }}>
      <Pressable onPress={onToggle} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14 }}>
        <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? C.ok : C.ink }}>
          {done ? <Ionicons name="checkmark" size={15} color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{n}</Text>}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '800', fontSize: 14.5, color: C.ink }}>{title}</Text>
          {!open && summary ? <Text numberOfLines={1} style={{ color: C.muted, fontSize: 12.5, marginTop: 2 }}>{summary}</Text> : null}
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted} />
      </Pressable>
      {open ? <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>{children}</View> : null}
    </View>
  );
}

/** A simple drop-down: tap the field, pick from the list. */
function Select({ label, value, options, onChange, placeholder = 'Select' }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={{ fontWeight: '600', color: C.ink2, marginBottom: 6, fontSize: 12.5 }}>{label}</Text> : null}
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: open ? C.ink : C.line, borderRadius: R.s, paddingHorizontal: 12, height: 44, backgroundColor: '#fff' }}>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: value ? C.ink : '#a8a29b' }}>{value ? (options.find((o) => o.value === value)?.label || value) : placeholder}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted} />
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: R.s, marginTop: 4, backgroundColor: '#fff', overflow: 'hidden' }}>
          {options.map((o, i) => (
            <Pressable key={o.value} onPress={() => { onChange(o.value); setOpen(false); }}
              style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line, backgroundColor: o.value === value ? C.brandXL : '#fff' }}>
              <Text style={{ flex: 1, fontSize: 14, color: C.ink, fontWeight: o.value === value ? '800' : '500' }}>{o.label}</Text>
              {o.note ? <Text style={{ color: C.muted, fontSize: 12.5, marginRight: 8 }}>{o.note}</Text> : null}
              {o.value === value ? <Ionicons name="checkmark" size={16} color={C.brand} /> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const fieldLabel = { fontWeight: '600', color: C.ink2, marginBottom: 6, fontSize: 12.5 };

export default function Checkout() {
  const router = useRouter();
  const { user, cart, clearCart, settings, fmt, toast } = useApp();
  const { data: products, error, loading, reload } = useLoad(() => api('/api/products', { auth: false }), []);
  const [addr, setAddr] = useState({
    fullName: user?.name || '', phone: user?.phone || '', line1: '', city: user?.city || '', region: ''
  });
  const [chosen, setMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState(null); // {code, percent}
  const [couponErr, setCouponErr] = useState('');
  const [placing, setPlacing] = useState(false);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(null); // {order, payment} while a payment sheet is open
  const [zoneName, setZoneName] = useState('');
  const [openSec, setOpenSec] = useState('address');
  const insets = useSafeAreaInsets();
  const [placed, setPlaced] = useState(false); // stops the empty-cart redirect after a successful order

  const pd = settings.paymentDetails || { bank: {}, momo: [] };
  const momoOpts = (pd.momo || []).filter((m) => m.number);
  // Online payment (the secure payment page) and manual mobile money. The server says which methods are open.
  const open = settings.paymentMethods || [];
  const METHODS = [
    ...(open.includes('monime') ? [{ id: 'monime', title: settings.cardsEnabled ? 'Card or mobile money' : 'Pay online with mobile money', sub: (settings.cardsEnabled ? 'Visa, Mastercard, ' : '') + 'Orange Money, Afrimoney' }] : []),
    ...(open.includes('momo') && momoOpts.length ? [{ id: 'momo', title: 'Send mobile money yourself', sub: momoOpts.map((m) => m.provider).join(', ') }] : [])
  ];
  const method = METHODS.some((m) => m.id === chosen) ? chosen : (METHODS[0] ? METHODS[0].id : '');

  if (!user) return <Redirect href="/login" />;
  if (!cart.length && !placed) return <Redirect href="/cart" />;
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  const lines = cart.map((i) => ({ ...i, p: byId[i.productId] })).filter((l) => l.p);
  const subtotal = lines.reduce((s, l) => s + l.p.priceUSD * l.qty, 0);
  const discount = coupon ? Math.round(subtotal * coupon.percent) / 100 : 0;
  const zones = (settings.deliveryZones && settings.deliveryZones.length) ? settings.deliveryZones
    : [{ name: 'Freetown', feeUSD: settings.shippingFeeUSD, freeOverUSD: settings.freeShippingOverUSD }];
  const zone = zones.find((z) => z.name === zoneName) || zones[0];
  const freeShip = (settings.freeShippingOverUSD || 0) > 0 && subtotal - discount >= settings.freeShippingOverUSD;   // free everywhere: no area needed
  const shipping = freeShip ? 0 : zone.feeUSD;
  const total = subtotal - discount + shipping;
  const set = (k) => (v) => setAddr((a) => ({ ...a, [k]: v }));

  const applyCoupon = async () => {
    setCouponErr('');
    try { setCoupon(await api('/api/coupons/validate?code=' + encodeURIComponent(couponInput.trim()))); toast('Coupon applied'); }
    catch (e) { setCoupon(null); setCouponErr(e.message); }
  };

  const goToOrder = (id) => router.replace('/order/' + id);

  const place = async () => {
    setErr('');
    if (!addr.fullName || !addr.phone || !addr.line1 || !addr.city) {
      setOpenSec('address');
      return setErr('Please fill in your name, phone, address and city.');
    }
    if (!method) return setErr('Online payments are being set up. Please check back soon.');
    setPlacing(true);
    try {
      const res = await api('/api/orders', {
        method: 'POST',
        body: {
          items: lines.map((l) => ({ productId: l.productId, qty: l.qty, size: l.size || '' })),
          address: { ...addr, zone: freeShip ? '' : zone.name }, paymentMethod: method, coupon: coupon?.code || '', notes
        }
      });
      setPlaced(true);
      clearCart();
      if (method === 'monime') {
        // open the secure payment page; the order screen confirms the payment when the customer comes back
        let url = '';
        try { url = (await api('/api/orders/' + encodeURIComponent(res.order.id) + '/monime/start', { method: 'POST', body: { app: true } })).url; } catch (e2) { toast(e2.message); }
        goToOrder(res.order.id);
        if (url) { try { await WebBrowser.openAuthSessionAsync(url, 'zupa://pay-return'); } catch { /* the order screen has a Pay now button */ } }
      } else if (res.payment && method === 'momo') setPending(res);
      else goToOrder(res.order.id);
    } catch (e) { setErr(e.message); } finally { setPlacing(false); }
  };

  const toggle = (k) => setOpenSec(openSec === k ? '' : k);
  const addrDone = !!(addr.fullName && addr.phone && addr.line1 && addr.city);
  const addrSummary = addrDone ? `${addr.fullName} · ${addr.phone} · ${addr.line1}, ${addr.city}` : 'Add your delivery details';
  const methodObj = METHODS.find((m) => m.id === method);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const compactField = { marginBottom: 12 };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Page contentStyle={{ paddingTop: 8, paddingBottom: 24 }}>
        <Section n="1" title="Delivery address" summary={addrSummary} done={addrDone} open={openSec === 'address'} onToggle={() => toggle('address')}>
          <Field label="Full name" value={addr.fullName} onChangeText={set('fullName')} autoCapitalize="words" style={compactField} />
          <Field label="Phone" value={addr.phone} onChangeText={set('phone')} keyboardType="phone-pad" style={compactField} />
          <Field label="Address" value={addr.line1} onChangeText={set('line1')} autoCapitalize="sentences" placeholder="Street, area, landmark" style={compactField} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field label="City" value={addr.city} onChangeText={set('city')} autoCapitalize="words" style={{ flex: 1, marginBottom: 12 }} />
            <View style={{ flex: 1 }}>
              <Select label="Region" value={addr.region} placeholder="Select" onChange={set('region')} options={REGIONS.map((r) => ({ value: r, label: r }))} />
            </View>
          </View>
          {freeShip ? (
            <View style={{ backgroundColor: C.okL, borderRadius: R.s, padding: 10, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="checkmark-circle" size={18} color={C.ok} />
              <Text style={{ color: C.okD, fontWeight: '700', flex: 1, fontSize: 13 }}>Free delivery on this order. No area needed.</Text>
            </View>
          ) : zones.length > 1 ? (
            <Select label="Delivery area" value={zone.name} onChange={setZoneName}
              options={zones.map((z) => ({ value: z.name, label: z.name, note: z.feeUSD ? fmt(z.feeUSD) : 'Free' }))} />
          ) : null}
          <Field label="Order notes (optional)" value={notes} onChangeText={setNotes} autoCapitalize="sentences" placeholder="Anything the rider should know" style={{ marginBottom: 12 }} />
          <Pressable onPress={() => setOpenSec('pay')} style={{ backgroundColor: C.ink, borderRadius: R.s, height: 42, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Continue to payment</Text>
          </Pressable>
        </Section>

        <Section n="2" title="Payment method" summary={methodObj ? methodObj.title : 'Choose how to pay'} done={!!methodObj} open={openSec === 'pay'} onToggle={() => toggle('pay')}>
          {METHODS.length ? null : <Text style={{ color: C.red, fontWeight: '700' }}>Online payments are being set up. Please check back soon.</Text>}
          {METHODS.map((m, i) => {
            const on = method === m.id;
            return (
              <Pressable key={m.id} onPress={() => setMethod(m.id)} style={{
                flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: i === METHODS.length - 1 ? 0 : 8, borderRadius: R.s,
                borderWidth: 1.5, borderColor: on ? C.brand : C.line, backgroundColor: on ? C.brandXL : '#fff'
              }}>
                <Ionicons name={METHOD[m.id].icon} size={22} color={on ? C.brand : C.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: C.ink, fontSize: 14 }}>{m.title}</Text>
                  <Text style={{ color: C.muted, fontSize: 12 }}>{m.sub}</Text>
                </View>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? C.brand : C.line} />
              </Pressable>
            );
          })}
          {method === 'monime' ? <Text style={{ color: C.muted, fontSize: 12, marginTop: 10 }}>You will be taken to a secure payment page, then back here.</Text> : null}
        </Section>

        <Section n="3" title="Coupon" summary={coupon ? `${coupon.code} applied: ${coupon.percent}% off` : 'Have a code? Add it here'} done={!!coupon} open={openSec === 'coupon'} onToggle={() => toggle('coupon')}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Field value={couponInput} onChangeText={setCouponInput} placeholder="Enter code" autoCapitalize="characters" style={{ flex: 1, marginBottom: 0 }} error={couponErr} />
            <Pressable onPress={applyCoupon} disabled={!couponInput.trim()} style={{ backgroundColor: couponInput.trim() ? C.ink : '#c9c9c9', borderRadius: R.s, height: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Apply</Text>
            </Pressable>
          </View>
          {coupon ? <Text style={{ color: C.ok, fontWeight: '700', marginTop: 8, fontSize: 13 }}>{coupon.code} applied: {coupon.percent}% off</Text> : null}
        </Section>

        <Section n="4" title="Order summary" summary={`${count} item${count === 1 ? '' : 's'} · ${fmt(total)}`} done={false} open={openSec === 'summary'} onToggle={() => toggle('summary')}>
          {lines.map((l) => <Row key={l.productId + '|' + (l.size || '')} label={`${l.qty} × ${l.p.name}${l.p.unit ? ' (' + unitNote(l.p) + ')' : ''}${l.size ? ' (' + l.size + ')' : ''}`} value={fmt(l.p.priceUSD * l.qty)} />)}
        </Section>

        <View style={{ backgroundColor: '#fff', borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, padding: 14, gap: 2 }}>
          <Row label="Subtotal" value={fmt(subtotal)} />
          {discount ? <Row label={`Discount (${coupon.code})`} value={'−' + fmt(discount)} color={C.ok} /> : null}
          <Row label="Delivery" value={shipping ? fmt(shipping) : 'Free'} color={shipping ? undefined : C.ok} />
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Row label="Total" value={fmt(total)} bold />
        </View>
        {err ? <Text style={{ color: C.red, fontWeight: '600', marginHorizontal: 14, marginTop: 10 }}>{err}</Text> : null}
      </Page>

      {/* sticky place-order bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10 + insets.bottom, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#fff' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.muted, fontSize: 11.5 }}>Total</Text>
          <Text numberOfLines={1} style={{ color: C.ink, fontWeight: '900', fontSize: 17 }}>{fmt(total)}</Text>
        </View>
        <Pressable onPress={place} disabled={placing} accessibilityRole="button"
          style={{ backgroundColor: placing ? '#f0a77d' : C.brand, borderRadius: 8, paddingHorizontal: 24, height: 44, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="lock-closed-outline" size={16} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14.5 }}>{placing ? 'Placing…' : 'Place order'}</Text>
        </Pressable>
      </View>

      {/* Payment sheets: closing without paying still leaves a valid order the customer can pay from Orders. */}
      <TransferModal
        visible={!!pending}
        payment={pending?.payment} order={pending?.order || {}}
        onClose={() => { const id = pending.order.id; setPending(null); goToOrder(id); }}
        onSubmitted={() => { const id = pending.order.id; setPending(null); goToOrder(id); }}
      />
    </View>
  );
}
