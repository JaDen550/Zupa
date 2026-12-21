import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { Text } from '../components/ScaledText';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppProvider, useApp } from '../context/AppContext';
import { C } from '../lib/theme';
import Snow from '../components/Snow';
import { activeSeason } from '../lib/season';

function Shell() {
  const { ready, settings, isAdmin } = useApp();
  const path = usePathname();
  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.brand} size="large" />
      </View>
    );
  }
  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTitleAllowFontScaling: false,
          headerStyle: { backgroundColor: '#fff' }, headerTintColor: C.brandD,
          headerTitleStyle: { fontWeight: '800', color: C.ink }, headerShadowVisible: false,
          contentStyle: { backgroundColor: C.bg }, headerBackTitle: 'Back'
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="product/[id]" options={{ title: '' }} />
        <Stack.Screen name="orders" options={{ title: 'My Orders' }} />
        <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
        <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
        <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
        <Stack.Screen name="wishlist" options={{ title: 'Wishlist' }} />
        <Stack.Screen name="login" options={{ title: 'Sign in', presentation: 'modal' }} />
 <Stack.Screen name="forgot" options={{ title: 'Reset password', presentation: 'modal' }} />
        <Stack.Screen name="register" options={{ title: 'Create account', presentation: 'modal' }} />
        <Stack.Screen name="pay-return" options={{ headerShown: false, animation: 'none' }} />
        <Stack.Screen name="admin" options={{ headerShown: false }} />
      </Stack>
      {activeSeason(settings, isAdmin) && !String(path).startsWith('/admin') ? <Snow /> : null}
    </>
  );
}

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <Shell />
      </AppProvider>
    </GestureHandlerRootView>
  );
}

// If a screen crashes, show what went wrong instead of silently restarting the app.
export function ErrorBoundary({ error, retry }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#fff', padding: 24, paddingTop: 70 }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Something went wrong on this screen</Text>
      <Text style={{ color: C.muted, marginTop: 6 }}>Please screenshot this and send it to support.</Text>
      <ScrollView style={{ marginTop: 14, backgroundColor: '#f6f6f6', borderRadius: 10, padding: 12 }}>
        <Text selectable style={{ color: '#b91c1c', fontWeight: '700' }}>{String((error && error.message) || error)}</Text>
        <Text selectable style={{ color: '#444', fontSize: 11, marginTop: 8 }}>{String((error && error.stack) || '').split('\n').slice(0, 8).join('\n')}</Text>
      </ScrollView>
      <Pressable onPress={retry} style={{ marginTop: 16, backgroundColor: C.brand, borderRadius: 12, padding: 14, alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '800' }}>Try again</Text>
      </Pressable>
    </View>
  );
}
