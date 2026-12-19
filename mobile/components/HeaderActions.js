import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { C } from '../lib/theme';

// Cart + Orders buttons shown in the top-right corner of every main screen.
export default function HeaderActions({ light = false }) {
  const router = useRouter();
  const { cartCount, user } = useApp();
  const [unread, setUnread] = useState(0);
  const refreshUnread = useCallback(async () => {
    if (!user || user.role === 'admin') { setUnread(0); return; }
    try { const r = await api('/api/notifications'); setUnread(r.unread || 0); } catch { /* offline: keep the old number */ }
  }, [user?.id]);
  useFocusEffect(useCallback(() => { refreshUnread(); }, [refreshUnread]));
  useEffect(() => { const t = setInterval(refreshUnread, 60000); return () => clearInterval(t); }, [refreshUnread]);
  if (user && user.role === 'admin') return null; // admins oversee the store, they do not shop
  const color = light ? '#fff' : C.ink;
  const Btn = ({ icon, label, href, badge }) => (
    <Pressable onPress={() => router.push(href)} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={24} color={light ? '#fff' : C.ink} />
      {badge > 0 ? (
        <View style={{ position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#e11d2e', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', gap: 0, marginRight: 8 }}>
      {user ? <Btn icon="notifications-outline" label="Notifications" href="/notifications" badge={unread} /> : null}
      <Btn icon="receipt-outline" label="My orders" href="/orders" />
    </View>
  );
}
