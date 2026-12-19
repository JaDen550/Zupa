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

  return (
    <Page>
      <View style={{ padding: 16, gap: 10 }}>
        {missing > 0 ? (
          <View style={{ backgroundColor: C.goldL, borderRadius: R.m, padding: 12 }}>
            <Text style={{ color: C.amber, fontWeight: '700' }}>Add {fmt(missing)} more for free delivery</Text>
          </View>
        ) : unlocked ? (
          <View style={{ backgroundColor: C.okL, borderRadius: R.m, padding: 12 }}>
            <Text style={{ color: C.okD, fontWeight: '700' }}>You've unlocked free delivery</Text>
          </View>
        ) : null}

        {lines.map(({ p, qty, size }) => (
          <Card key={p.id + '|' + (size || '')} style={{ flexDirection: 'row', gap: 12 }}>
            <Pressable onPress={() => router.push('/product/' + p.id)}>
              <Image source={{ uri: imageUrl(p.image) }} style={{ width: 84, height: 112, borderRadius: 4, backgroundColor: '#f3f3f3' }} resizeMode="cover" />
            </Pressable>
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={{ fontWeight: '700', color: C.ink }}>{p.name}</Text>
                  {p.unit ? <Text style={{ color: C.brandD, fontSize: 12.5, fontWeight: '600' }}>{unitNote(p)}</Text> : null}
                  {size ? <Text style={{ color: C.muted, fontSize: 12.5 }}>Size: {size}</Text> : null}
                </View>
                <Ionicons name="trash-outline" size={22} color={C.red} onPress={() => removeFromCart(p.id, size)} style={{ marginLeft: 8 }} />
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Stepper value={qty} onChange={(n) => setQty(p.id, n, size)} max={Math.max(1, p.stock)} />
                <Text style={{ fontWeight: '800', color: C.brandD }}>{fmt(p.priceUSD * qty)}</Text>
              </View>
              {qty > p.stock ? <Text style={{ color: C.red, fontSize: 12 }}>Only {p.stock} in stock</Text> : null}
            </View>
          </Card>
        ))}

        <Card>
          <Row label="Subtotal" value={fmt(subtotal)} />
          <Row label="Delivery" value={multi ? 'Chosen at checkout' : shipping ? fmt(shipping) : 'Free'} color={!multi && !shipping ? C.ok : undefined} />
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          {multi ? null : <Row label="Total" value={fmt(subtotal + shipping)} bold />}
          <Text style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>Coupons can be applied at checkout.</Text>
        </Card>

        <Button
          title={user ? 'Proceed to checkout' : 'Sign in to checkout'}
          icon={user ? 'lock-closed-outline' : 'log-in-outline'}
          onPress={() => router.push(user ? '/checkout' : '/login')}
        />
      </View>
    </Page>
  );
}
