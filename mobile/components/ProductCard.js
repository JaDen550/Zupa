import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { imageUrl } from '../lib/api';
import { C } from '../lib/theme';
import { dealPct, unitNote } from '../lib/format';

/** Shein-style card: edge-to-edge photo, price in the brand colour, a red discount tag and a small add-to-bag button. */
export default function ProductCard({ p, width, compact }) {
  const router = useRouter();
  const { fmt, wishlist, toggleWish, addToCart } = useApp();
  const wished = wishlist.includes(p.id);
  const out = p.stock <= 0;
  const deal = p.wasPriceUSD > p.priceUSD;
  const few = !out && p.stock <= 5;
  return (
    <Pressable onPress={() => router.push('/product/' + p.id)} style={{ width, backgroundColor: '#fff' }}>
      <View style={{ backgroundColor: '#f3f3f3', borderRadius: 4, overflow: 'hidden' }}>
        <Image source={{ uri: imageUrl(p.image) }} style={{ width: '100%', aspectRatio: 0.82, opacity: out ? 0.55 : 1 }} resizeMode="cover" />
        {deal ? (
          <View style={{ position: 'absolute', left: 0, top: 8, backgroundColor: '#e11d2e', paddingHorizontal: 7, paddingVertical: 2, borderTopRightRadius: 4, borderBottomRightRadius: 4 }}>
            <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '800' }}>-{dealPct(p)}%</Text>
          </View>
        ) : null}
        {out ? (
          <View style={{ position: 'absolute', left: 8, bottom: 8, backgroundColor: C.ink, borderRadius: 3, paddingHorizontal: 7, paddingVertical: 2 }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Sold out</Text>
          </View>
        ) : few ? (
          <View style={{ position: 'absolute', left: 0, bottom: 0, right: 0, backgroundColor: 'rgba(225,29,46,0.9)', paddingVertical: 2 }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', textAlign: 'center' }}>Only a few left</Text>
          </View>
        ) : null}
        <Pressable hitSlop={8} onPress={() => toggleWish(p.id)} accessibilityLabel="Save to wishlist"
          style={{ position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.85)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={wished ? 'heart' : 'heart-outline'} size={16} color={wished ? C.red : C.ink2} />
        </Pressable>
      </View>
      <View style={{ paddingTop: 7, paddingHorizontal: 2 }}>
        <Text numberOfLines={1} style={{ color: C.ink2, fontSize: 13 }}>{p.name}</Text>
        {!compact && p.unit ? <Text style={{ color: C.muted, fontSize: 11.5, marginTop: 1 }}>{unitNote(p)}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ color: C.brandD, fontWeight: '900', fontSize: 16 }}>{fmt(p.priceUSD)}</Text>
            {deal ? <Text style={{ color: C.muted, fontSize: 11.5, textDecorationLine: 'line-through' }}>{fmt(p.wasPriceUSD)}</Text> : null}
          </View>
          <Pressable disabled={out} hitSlop={6}
            onPress={() => (Array.isArray(p.sizes) && p.sizes.length ? router.push('/product/' + p.id) : addToCart(p.id, 1))}
            accessibilityLabel="Add to cart"
            style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: out ? C.line : C.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="bag-add-outline" size={18} color={out ? C.line : C.ink} />
          </Pressable>
        </View>
        {!compact && p.reviewCount ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 }}>
            <Ionicons name="star" size={12} color={C.gold} />
            <Text style={{ color: C.muted, fontSize: 11.5 }}>{p.rating} ({p.reviewCount})</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
