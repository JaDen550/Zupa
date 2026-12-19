import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import ProductCard from './ProductCard';

/** Tight two-column grid (three on tablets), like a fashion app: small gaps, photos first. */
export default function ProductGrid({ products, width: given }) {
  const win = useWindowDimensions().width;
  const width = given || win;
  const cols = width >= 700 ? 3 : 2;
  const gap = 6, pad = given ? 6 : 8;
  const w = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, columnGap: gap, paddingHorizontal: pad }}>
      {products.map((p) => <ProductCard key={p.id} p={p} width={w} />)}
    </View>
  );
}
