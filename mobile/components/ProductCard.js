import React from 'react';
import { Image, Pressable, View } from 'react-native';
import { Text } from './ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { imageUrl } from '../lib/api';
import { C } from '../lib/theme';
import { dealPct, unitNote } from '../lib/format';

/** Shein-style card: a tall edge-to-edge photo, a small bag button on the photo, a red tag, and one clean price line under it. */
export default function ProductCard({ p, width, compact }) {
  const router = useRouter();
  const { fmt, wishlist, toggleWish, addToCart } = useApp();
  const wished = wishlist.includes(p.id);
  const out = p.stock <= 0;
  const deal = p.wasPriceUSD > p.priceUSD;
  const few = !out && p.stock <= 5;
  const needsSize = Array.isArray(p.sizes) && p.sizes.length > 0;
  return (
    <Pressable onPress={() => router.push('/product/' + p.id)} style={{ width, backgroundColor: '#fff' }}>
      <View style={{ backgroundColor: '#f3f3f3', overflow: 'hidden' }}>
        <Image source={{ uri: imageUrl(p.image) }} style={{ width: '100%', aspectRatio: 0.78, opacity: out ? 0.5 : 1 }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
        {deal ? (
          <View style={{ position: 'absolute', left: 0, top: 6, backgroundColor: '#e11d2e', paddingHorizontal: 6, paddingVertical: 1.5, borderTopRightRadius: 3, borderBottomRightRadius: 3 }}>
            <Text style={{ color: '#fff', fontSize: 10.5, fontWeight: '800' }}>-{dealPct(p)}%</Text>
          </View>
        ) : null}
        <Pressable hitSlop={8} onPress={() => toggleWish(p.id)} accessibilityLabel="Save to wishlist"
          style={{ position: 'absolute', top: 5, right: 5, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={wished ? 'heart' : 'heart-outline'} size={14} color={wished ? C.red : C.ink2} />
        </Pressable>
        {out ? (
          <View style={{ position: 'absolute', left: 6, bottom: 6, backgroundColor: C.ink, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 1.5 }}>
            <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>Sold out</Text>
          </View>
        ) : (
          <Pressable hitSlop={6} onPress={() => (needsSize ? router.push('/product/' + p.id) : addToCart(p.id, 1))} accessibilityLabel="Add to cart"
            style={{ position: 'absolute', right: 6, bottom: 6, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.95)', borderWidth: 1, borderColor: '#d9d9d9', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="bag-add-outline" size={16} color={C.ink} />
          </Pressable>
        )}
        {few ? (
          <View style={{ position: 'absolute', left: 0, bottom: 0, paddingHorizontal: 6, paddingVertical: 1.5, backgroundColor: 'rgba(225,29,46,0.92)', borderTopRightRadius: 3 }}>
            <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '700' }}>Only a few left</Text>
          </View>
        ) : null}
      </View>
      <View style={{ paddingTop: 5, paddingHorizontal: 1 }}>
        <Text numberOfLines={1} style={{ color: C.ink2, fontSize: 11.5 }}>{p.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 2 }}>
          <Text numberOfLines={1} style={{ color: deal ? '#e11d2e' : C.brandD, fontWeight: '800', fontSize: 14 }}>{fmt(p.priceUSD)}</Text>
          {deal ? <Text numberOfLines={1} style={{ color: C.muted, fontSize: 10.5, textDecorationLine: 'line-through', flexShrink: 1 }}>{fmt(p.wasPriceUSD)}</Text> : null}
        </View>
        {!compact && (p.unit || p.reviewCount) ? (
          <Text numberOfLines={1} style={{ color: C.muted, fontSize: 10.5, marginTop: 1 }}>
            {p.reviewCount ? `★ ${p.rating} (${p.reviewCount})` : ''}{p.reviewCount && p.unit ? '  ·  ' : ''}{p.unit ? unitNote(p) : ''}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
