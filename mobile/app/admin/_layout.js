import React from 'react';
import { Pressable } from 'react-native';
import { Redirect, Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../context/AppContext';
import { C } from '../../lib/theme';

const icon = (name) => ({ color, size, focused }) =>
  <Ionicons name={focused ? name : `${name}-outline`} size={size} color={color} />;

export default function AdminLayout() {
  const { user, isAdmin } = useApp();
  const router = useRouter();
  if (!user || !isAdmin) return <Redirect href="/" />; // customers never see the admin area
  // Back arrow on every admin screen: the sub-pages (customers, coupons, settings) go back to More; the rest leave the admin area.
  const SUB = ['customers', 'coupons', 'settings'];
  const back = (name) => () => (
    <Pressable hitSlop={10} accessibilityLabel="Back" style={{ paddingHorizontal: 14 }}
      onPress={() => (SUB.includes(name) ? router.navigate('/admin/more') : router.navigate('/account'))}>
      <Ionicons name="arrow-back" size={24} color={C.brandD} />
    </Pressable>
  );

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerTitleAllowFontScaling: false, tabBarAllowFontScaling: false,
        headerLeft: back(route.name),
        tabBarActiveTintColor: C.purple, tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontWeight: '700', fontSize: 11 },
        headerStyle: { backgroundColor: '#fff' }, headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800', color: C.ink }, sceneStyle: { backgroundColor: C.bg }
      })}>
      <Tabs.Screen name="index" options={{ title: 'Dashboard', tabBarIcon: icon('speedometer') }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarIcon: icon('receipt') }} />
      <Tabs.Screen name="payments" options={{ title: 'Payments', tabBarIcon: icon('card') }} />
      <Tabs.Screen name="products" options={{ title: 'Products', tabBarIcon: icon('cube') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu') }} />
      <Tabs.Screen name="customers" options={{ title: 'Customers', href: null }} />
      <Tabs.Screen name="coupons" options={{ title: 'Coupons', href: null }} />
      <Tabs.Screen name="settings" options={{ title: 'Store settings', href: null }} />
    </Tabs>
  );
}
