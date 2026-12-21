import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './ScaledText';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../lib/theme';

/** Full-width promo slides for the home hero. `padTop` leaves room for the header that floats over the picture. */
export default function PromoBanner({ kind, title, line, label, onPress, padTop = 14 }) {
  const dark = kind === 'brand';
  const colors = dark ? ['#1f2124', '#33363b', '#4a4d54'] : ['#b93a07', '#ea580c', '#fb923c'];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ flex: 1 }}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, paddingTop: padTop, paddingBottom: 30, paddingLeft: 18, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: padTop - 40, width: 210, height: 210, borderRadius: 105, borderWidth: 28, borderColor: 'rgba(255,255,255,0.08)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', right: 30, bottom: -70, width: 170, height: 170, borderRadius: 85, backgroundColor: dark ? 'rgba(234,88,12,0.35)' : 'rgba(251,191,36,0.28)' }} />
        <View pointerEvents="none" style={{ position: 'absolute', right: 26, top: padTop + 14, width: 84, height: 84, borderRadius: 42, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 4 }}>
          <Ionicons name={dark ? 'bag-handle' : 'bicycle'} size={42} color={C.brandD} />
        </View>
        <View style={{ maxWidth: '62%' }}>
          <Text style={{ color: '#fde68a', fontSize: 11.5, fontWeight: '800', letterSpacing: 1.6 }}>{label}</Text>
          <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900', marginTop: 3, lineHeight: 30 }}>{title}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.95)', marginTop: 3, fontSize: 13 }}>{line}</Text>
          <View style={{ alignSelf: 'flex-start', marginTop: 12, backgroundColor: dark ? C.brand : '#1f2124', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 }}>
            <Text style={{ color: dark ? '#fff' : '#fbbf24', fontWeight: '800', fontSize: 12.5 }}>Shop now</Text>
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
}
