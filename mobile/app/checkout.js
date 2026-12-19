import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { C, R, METHOD } from '../lib/theme';
import { unitNote } from '../lib/format';
import { Button, Card, ErrorBox, Field, Loading, Page, Row } from '../components/ui';
import { TransferModal } from '../components/PaymentModals';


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
        try { url = (await api('/api/orders/' + encodeURIComponent(res.order.id) + '/monime/start', { method: 'POST', body: {} })).url; } catch (e2) { toast(e2.message); }
        goToOrder(res.order.id);
        if (url) { try { await WebBrowser.openBrowserAsync(url); } catch { /* the order screen has a Pay now button */ } }
      } else if (res.payment && method === 'momo') setPending(res);
      else goToOrder(res.order.id);
    } catch (e) { setErr(e.message); } finally { setPlacing(false); }
  };

  return (
    <Page>
      <View style={{ padding: 16, gap: 14 }}>
        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 12 }}>Delivery details</Text>
          <Field label="Full name" value={addr.fullName} onChangeText={set('fullName')} autoCapitalize="words" />
          <Field label="Phone" value={addr.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
          {freeShip ? (
            <View style={{ backgroundColor: C.okL, borderRadius: R.m, padding: 10, marginBottom: 12 }}>
              <Text style={{ color: C.okD, fontWeight: '700' }}>Free delivery on this order. No area needed.</Text>
            </View>
          ) : zones.length > 1 ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ fontWeight: '700', color: C.ink2, marginBottom: 8 }}>Delivery area</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {zones.map((z) => (
                  <Pressable key={z.name} onPress={() => setZoneName(z.name)}
                    style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: zone.name === z.name ? C.brand : C.line, backgroundColor: zone.name === z.name ? C.brandL : '#fff' }}>
                    <Text style={{ fontWeight: '800', color: zone.name === z.name ? C.brandD : C.ink }}>{z.name}</Text>
                    <Text style={{ fontSize: 12, color: C.muted }}>{z.feeUSD ? fmt(z.feeUSD) : 'Free'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <Field label="Address" value={addr.line1} onChangeText={set('line1')} autoCapitalize="sentences" placeholder="Street, area, landmark" />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Field label="City" value={addr.city} onChangeText={set('city')} autoCapitalize="words" style={{ flex: 1 }} />
            <Field label="Region" value={addr.region} onChangeText={set('region')} autoCapitalize="words" style={{ flex: 1 }} />
          </View>
          <Field label="Order notes (optional)" value={notes} onChangeText={setNotes} autoCapitalize="sentences" style={{ marginBottom: 0 }} />
        </Card>

        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 10 }}>Payment method</Text>
          {METHODS.length ? null : <Text style={{ color: C.red, fontWeight: '700' }}>Online payments are being set up. Please check back soon.</Text>}
          {METHODS.map((m) => {
            const on = method === m.id;
            return (
              <Pressable key={m.id} onPress={() => setMethod(m.id)} style={{
                flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8, borderRadius: R.m,
                borderWidth: 1.5, borderColor: on ? C.brand : C.line, backgroundColor: on ? C.brandXL : '#fff'
              }}>
                <Ionicons name={METHOD[m.id].icon} size={24} color={on ? C.brand : C.muted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', color: C.ink }}>{m.title}</Text>
                  <Text style={{ color: C.muted, fontSize: 12.5 }}>{m.sub}</Text>
                </View>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? C.brand : C.line} />
              </Pressable>
            );
          })}
        </Card>

        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 10 }}>Coupon</Text>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Field value={couponInput} onChangeText={setCouponInput} placeholder="e.g. FREETOWN10" autoCapitalize="characters" style={{ flex: 1, marginBottom: 0 }} error={couponErr} />
            <Button title="Apply" variant="soft" onPress={applyCoupon} disabled={!couponInput.trim()} style={{ paddingVertical: 12 }} />
          </View>
          {coupon ? <Text style={{ color: C.ok, fontWeight: '700', marginTop: 8 }}>{coupon.code} applied: {coupon.percent}% off</Text> : null}
        </Card>

        <Card>
          <Text style={{ fontWeight: '800', fontSize: 16, marginBottom: 8 }}>Summary</Text>
          {lines.map((l) => <Row key={l.productId + '|' + (l.size || '')} label={`${l.qty} × ${l.p.name}${l.p.unit ? ' (' + unitNote(l.p) + ')' : ''}${l.size ? ' (' + l.size + ')' : ''}`} value={fmt(l.p.priceUSD * l.qty)} />)}
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Row label="Subtotal" value={fmt(subtotal)} />
          {discount ? <Row label={`Discount (${coupon.code})`} value={'−' + fmt(discount)} color={C.ok} /> : null}
          <Row label="Delivery" value={shipping ? fmt(shipping) : 'Free'} color={shipping ? undefined : C.ok} />
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Row label="Total" value={fmt(total)} bold />
        </Card>

        {err ? <Text style={{ color: C.red, fontWeight: '600' }}>{err}</Text> : null}
        <Button title={`Place order · ${fmt(total)}`} icon="lock-closed-outline" onPress={place} loading={placing} />
      </View>

      {/* Payment sheets: closing without paying still leaves a valid order the customer can pay from Orders. */}
      <TransferModal
        visible={!!pending}
        payment={pending?.payment} order={pending?.order || {}}
        onClose={() => { const id = pending.order.id; setPending(null); goToOrder(id); }}
        onSubmitted={() => { const id = pending.order.id; setPending(null); goToOrder(id); }}
      />
    </Page>
  );
}
