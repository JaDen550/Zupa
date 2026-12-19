import React, { useEffect, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from './ScaledText';
import ProductCard from './ProductCard';
import { C } from '../lib/theme';

/** Tight two-column grid (three on tablets). Shows 12 at a time with a "Show more" button, so long lists stay fast. */
export default function ProductGrid({ products, width: given, pageSize = 12 }) {
  const win = useWindowDimensions().width;
  const width = given || win;
  const [n, setN] = useState(pageSize);
  useEffect(() => { setN(pageSize); }, [products.length, pageSize]);
  const cols = width >= 700 ? 3 : 2;
  const gap = 6, pad = given ? 6 : 8;
  const w = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
  const shown = products.slice(0, n);
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, columnGap: gap, paddingHorizontal: pad }}>
        {shown.map((p) => <ProductCard key={p.id} p={p} width={w} />)}
      </View>
      {products.length > n ? (
        <Pressable onPress={() => setN(n + pageSize)} style={{ alignSelf: 'center', marginTop: 18, borderWidth: 1.5, borderColor: C.ink, borderRadius: 20, paddingHorizontal: 26, paddingVertical: 9 }}>
          <Text style={{ fontWeight: '800', color: C.ink, fontSize: 13 }}>Show more</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
