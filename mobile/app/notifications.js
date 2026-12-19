import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { timeAgo } from '../lib/format';
import { C, R } from '../lib/theme';
import { Button, Empty, ErrorBox, Loading, Page } from '../components/ui';

// '#/order/ZP-123' (web link stored by the server) -> '/order/ZP-123'
const toRoute = (link) => (link || '').replace(/^#/, '');

export default function Notifications() {
  const router = useRouter();
  const { user } = useApp();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(
    () => (user ? api('/api/notifications') : Promise.resolve({ unread: 0, items: [] })), [user?.id]
  );

  if (!user) {
    return <Empty icon="notifications-outline" title="Sign in to see notifications" text="Order updates and deals on products you like appear here."
      action={<Button title="Sign in" onPress={() => router.push('/login')} />} />;
  }
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const items = (data && data.items) || [];
  if (!items.length) {
    return <Empty icon="notifications-outline" title="Nothing new" text="Order updates and deals on products you bought or looked at will show up here." />;
  }

  const open = async (n) => {
    try { await api('/api/notifications/read', { method: 'POST', body: { id: n.id } }); } catch { /* still open it */ }
    const r = toRoute(n.link);
    if (r) router.push(r);
  };
  const readAll = async () => { try { await api('/api/notifications/read', { method: 'POST', body: {} }); } catch {} reload(); };

  return (
    <Page onRefresh={refresh} refreshing={refreshing}>
      <View style={{ padding: 16, gap: 10 }}>
        {data.unread > 0 ? <Button title="Mark all as read" small variant="ghost" onPress={readAll} /> : null}
        {items.map((n) => (
          <Pressable key={n.id} onPress={() => open(n)}
            style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: R.m, borderWidth: 1, borderColor: n.readAt ? C.line : C.brand, backgroundColor: n.readAt ? '#fff' : C.brandL }}>
            <Ionicons name={n.type === 'deal' ? 'pricetag-outline' : 'cube-outline'} size={24} color={C.brandD} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', color: C.ink, fontSize: 15 }}>{n.title}</Text>
              <Text style={{ color: C.ink2, marginTop: 2, lineHeight: 19 }}>{n.body}</Text>
              <Text style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>{timeAgo(n.createdAt)}</Text>
            </View>
          </Pressable>
        ))}
      </View>
    </Page>
  );
}
