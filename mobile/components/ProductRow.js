import React from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';
import ProductCard from './ProductCard';

/** One row of compact products you swipe sideways (the Deals and gift-idea strips). */
export default function ProductRow({ products }) {
  const { width } = useWindowDimensions();
  const gap = 8, pad = 12;
  const cardW = Math.round(Math.min(width * 0.34, 160));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: pad, gap, paddingBottom: 6 }}>
      {products.map((p) => <ProductCard key={p.id} p={p} width={cardW} compact />)}
    </ScrollView>
  );
}
