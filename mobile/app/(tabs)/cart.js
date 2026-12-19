import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { Text } from '../../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { api, imageUrl } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { C, R } from '../../lib/theme';
import { unitNote } from '../../lib/format';
import { Button, Card, Empty, ErrorBox, Loading, Page, Row, Stepper } from '../../components/ui';

export default function Cart() {
  const router = useRouter();
  const { cart, setQty, removeFromCart, settings, fmt, user } = useApp();
  const { data, error, loading, reload } = useLoad(() => api('/api/products', { auth: false }), []);
  const products = Array.isArray(data) ? data : [];

  if (!cart.length) {
    return (
      <Empty icon="cart-outline" title="Your cart is empty" text="Add something you love from the shop."
        action={<Button title="Start shopping" onPress={() => router.push('/shop')} />} />
    );
  }
  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox message={error} onRetry={reload} />;

  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  // drop lines whose product disappeared / was deactivated
  const lines = cart.map((i) => ({ ...i, p: byId[i.productId] })).filter((l) => l.p);
  const subtotal = lines.reduce((s, l) => s + l.p.priceUSD * l.qty, 0);
  const zones = (settings.deliveryZones && settings.deliveryZones.length) ? settings.deliveryZones
    : [{ name: 'Freetown', feeUSD: settings.shippingFeeUSD, freeOverUSD: settings.freeShippingOverUSD }];
  const multi = zones.length > 1;           // with several delivery areas the fee is chosen at checkout
  const z0 = zones[0];
  const freeOver = settings.freeShippingOverUSD || 0;   // one store-wide free-delivery amount
  const unlocked = freeOver > 0 && subtotal >= freeOver;
  const shipping = unlocked || multi ? 0 : z0.feeUSD;
  const missing = freeOver > 0 && !unlocked ? freeOver - subtotal : 0;

  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = subtotal + shipping;
  const pct = freeOver > 0 ? Math.min(1, subtotal / freeOver) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <Page contentStyle={{ backgroundColor: '#fff', paddingBottom: 16 }}>
        {/* free-delivery progress */}
        {freeOver > 0 ? (
          <View style={{ backgroundColor: unlocked ? C.okL : '#fff7e6', paddingHorizontal: 14, paddingVertical: 10 }}>
            <Text style={{ color: unlocked ? C.okD : C.amber, fontWeight: '700', fontSize: 12.5 }}>
              {unlocked ? "You've unlocked free delivery" : `Add ${fmt(missing)} more for free delivery`}
            </Text>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(0,0,0,0.08)', marginTop: 7, overflow: 'hidden' }}>
              <View style={{ height: 4, width: `${Math.round(pct * 100)}%`, backgroundColor: unlocked ? C.ok : C.brand }} />
            </View>
          </View>
        ) : null}

        {lines.map(({ p, qty, size }) => (
          <View key={p.id + '|' + (size || '')} style={{ flexDirection: 'row', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Pressable onPress={() => router.push('/product/' + p.id)}>
              <Image source={{ uri: imageUrl(p.image) }} style={{ width: 78, height: 104, borderRadius: 4, backgroundColor: '#f3f3f3' }} resizeMode="cover" resizeMethod="resize" />
            </Pressable>
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={{ fontWeight: '600', color: C.ink, fontSize: 13, lineHeight: 17 }}>{p.name}</Text>
                  {(p.unit || size) ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>
                      {p.unit ? <Text style={{ backgroundColor: '#f3f3f3', color: C.ink2, fontSize: 10.5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 3, overflow: 'hidden' }}>{unitNote(p)}</Text> : null}
                      {size ? <Text style={{ backgroundColor: '#f3f3f3', color: C.ink2, fontSize: 10.5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 3, overflow: 'hidden' }}>Size {size}</Text> : null}
                    </View>
                  ) : null}
                </View>
                <Ionicons name="close" size={18} color={C.muted} onPress={() => removeFromCart(p.id, size)} accessibilityLabel="Remove" />
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', color: C.brandD, fontSize: 15 }}>{fmt(p.priceUSD * qty)}</Text>
                <Stepper small value={qty} onChange={(n) => setQty(p.id, n, size)} max={Math.max(1, p.stock)} />
              </View>
              {qty > p.stock ? <Text style={{ color: C.red, fontSize: 11 }}>Not enough in stock for this amount</Text> : null}
            </View>
          </View>
        ))}

        <View style={{ padding: 14, gap: 2 }}>
          <Row label="Subtotal" value={fmt(subtotal)} />
          <Row label="Delivery" value={multi ? 'Chosen at checkout' : shipping ? fmt(shipping) : 'Free'} color={!multi && !shipping ? C.ok : undefined} />
          <Text style={{ color: C.muted, fontSize: 11.5, marginTop: 6 }}>Coupons can be applied at checkout.</Text>
        </View>
      </Page>

      {/* sticky checkout bar */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#fff' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.muted, fontSize: 11.5 }}>{multi ? 'Subtotal' : 'Total'}</Text>
          <Text numberOfLines={1} style={{ color: C.ink, fontWeight: '900', fontSize: 17 }}>{fmt(multi ? subtotal : total)}</Text>
        </View>
        <Pressable onPress={() => router.push(user ? '/checkout' : '/login')} accessibilityRole="button"
          style={{ backgroundColor: C.brand, borderRadius: 8, paddingHorizontal: 22, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14.5 }}>{user ? `Checkout (${count})` : 'Sign in to checkout'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
