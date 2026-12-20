import React, { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Text } from '../components/ScaledText';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { api, imageUrl } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { fmtDay } from '../lib/format';
import { C, R } from '../lib/theme';
import { Badge, Button, Empty, ErrorBox, Loading, Page, TextTab } from '../components/ui';

export default function Orders() {
  const router = useRouter();
  const { user, fmt, toast } = useApp();
  const [tab, setTab] = useState('all');
  const { data, error, loading, refreshing, refresh, reload } = useLoad(
    () => (user ? api('/api/orders') : Promise.resolve([])), [user?.id]
  );

  if (!user) {
    return <Empty icon="receipt-outline" title="Sign in to see your orders" text="Track deliveries and payments in one place."
      action={<Button title="Sign in" onPress={() => router.push('/login')} />} />;
  }
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data.length) {
    return <Empty icon="receipt-outline" title="No orders yet" text="When you place an order it will show up here."
      action={<Button title="Browse products" onPress={() => router.push('/shop')} />} />;
  }

  const TABS = [
    { id: 'all', label: 'All', test: () => true },
    { id: 'pay', label: 'To pay', test: (o) => o.status === 'awaiting_payment' },
    { id: 'going', label: 'In progress', test: (o) => ['paid', 'processing', 'shipped'].includes(o.status) },
    { id: 'done', label: 'Delivered', test: (o) => o.status === 'delivered' }
  ];
  const cur = TABS.find((x) => x.id === tab) || TABS[0];
  const list = data.filter(cur.test);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: C.line, paddingHorizontal: 6 }}>
        {TABS.map((x) => <TextTab key={x.id} label={x.label} active={tab === x.id} onPress={() => setTab(x.id)} />)}
      </View>
      <Page onRefresh={refresh} refreshing={refreshing} contentStyle={{ paddingTop: 8 }}>
        {!list.length ? <Text style={{ textAlign: 'center', color: C.muted, marginTop: 40 }}>No orders here.</Text> : null}
        {list.map((o) => (
          <Pressable key={o.id} onPress={() => router.push('/order/' + o.id)} style={{ backgroundColor: '#fff', borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line, padding: 14, marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontWeight: '800', color: C.ink, fontSize: 14 }}>{o.id}</Text>
              <Badge status={o.status} />
            </View>
            <Text style={{ color: C.muted, marginTop: 2, fontSize: 12 }}>{fmtDay(o.createdAt)} · {o.items.length} item{o.items.length === 1 ? '' : 's'}</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, alignItems: 'center' }}>
              {o.items.slice(0, 4).map((i, idx) => (
                <Image key={idx} source={{ uri: imageUrl(i.image) }} resizeMethod="resize" style={{ width: 52, height: 68, borderRadius: 3, backgroundColor: '#f3f3f3' }} />
              ))}
              {o.items.length > 4 ? <Text style={{ fontWeight: '800', color: C.muted, marginLeft: 4 }}>+{o.items.length - 4}</Text> : null}
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Text style={{ color: C.muted, fontSize: 11.5 }}>Total</Text>
                <Text style={{ fontWeight: '900', color: C.ink, fontSize: 15 }}>{fmt(o.totalUSD, o.exchangeRate)}</Text>
              </View>
            </View>
            {o.status === 'awaiting_payment' ? (
              <View style={{ marginTop: 12, borderWidth: 1.5, borderColor: C.brand, borderRadius: 18, height: 34, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.brand, fontWeight: '800', fontSize: 13 }}>Pay now</Text>
              </View>
            ) : null}
            {o.status === 'delivered' ? (
              o.receivedAt
                ? <Text style={{ color: C.ok, fontWeight: '800', marginTop: 10, fontSize: 13 }}>Received</Text>
                : <Pressable style={{ marginTop: 12, borderWidth: 1.5, borderColor: C.brand, borderRadius: 18, height: 34, alignItems: 'center', justifyContent: 'center' }} onPress={async () => {
                    try { await api('/api/orders/' + o.id + '/received', { method: 'POST', body: {} }); toast('Thanks! Marked as received'); reload(); }
                    catch (e) { toast(e.message); }
                  }}><Text style={{ color: C.brand, fontWeight: '800', fontSize: 13 }}>Mark as received</Text></Pressable>
            ) : null}
          </Pressable>
        ))}
      </Page>
    </View>
  );
}
