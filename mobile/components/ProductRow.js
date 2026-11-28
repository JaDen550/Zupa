import React from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';
import ProductCard from './ProductCard';

/** One row of products you swipe left and right. Cards snap into place and the next card peeks in from the edge. */
export default function ProductRow({ products }) {
  const { width } = useWindowDimensions();
  const gap = 12, pad = 16;
  const cardW = Math.round(Math.min(width * 0.44, 210));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      snapToInterval={cardW + gap}
      snapToAlignment="start"
      decelerationRate="fast"
      contentContainerStyle={{ paddingHorizontal: pad, gap, paddingBottom: 6 }}>
      {products.map((p) => <ProductCard key={p.id} p={p} width={cardW} />)}
    </ScrollView>
  );
}
