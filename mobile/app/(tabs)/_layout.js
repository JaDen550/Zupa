import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';
import HeaderActions from '../../components/HeaderActions';
import { C } from '../../lib/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppContext';

const icon = (name) => ({ color, size, focused }) =>
  <Ionicons name={focused ? name : `${name}-outline`} size={size} color={color} />;

export default function TabsLayout() {
  const router = useRouter();
  const { cartCount } = useApp();
  const insets = useSafeAreaInsets();   // the phone's own buttons / gesture bar must never cover our tabs
  const back = () => (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={10} style={{ marginLeft: 14 }}>
      <Ionicons name="chevron-back" size={24} color={C.ink} />
    </Pressable>
  );
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerTitleAllowFontScaling: false, tabBarAllowFontScaling: false,
        headerRight: () => <HeaderActions />,
        tabBarActiveTintColor: C.brand, tabBarInactiveTintColor: '#8a8a8a',
        tabBarStyle: { backgroundColor: '#fff', borderTopColor: C.line, height: 54 + insets.bottom, paddingBottom: 6 + insets.bottom, paddingTop: 4 },
        tabBarBadgeStyle: { backgroundColor: '#e11d2e', color: '#fff', fontWeight: '800', fontSize: 10.5 },
        tabBarLabelStyle: { fontWeight: '700', fontSize: 10.5 },
        headerStyle: { backgroundColor: '#fff' }, headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '800', color: C.ink }, sceneStyle: { backgroundColor: C.bg }
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', headerShown: false, tabBarIcon: icon('home') }} />
      <Tabs.Screen name="shop" options={{ title: 'Categories', headerShown: false, tabBarIcon: icon('grid') }} />
      <Tabs.Screen name="cart" options={{ title: 'Cart', headerRight: () => null, tabBarBadge: cartCount > 0 ? (cartCount > 99 ? '99+' : cartCount) : undefined, tabBarIcon: icon('cart') }} />
      <Tabs.Screen name="account" options={{ title: 'Me', tabBarIcon: icon('person') }} />
    </Tabs>
  );
}
