import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { C } from '../lib/theme';

/** Swipeable banners that slide by themselves every few seconds, with dots underneath. Each child is one slide. */
export default function Carousel({ children, height = 160 }) {
  const { width } = useWindowDimensions();
  const slides = React.Children.toArray(children);
  const [i, setI] = useState(0);
  const ref = useRef(null);
  const idx = useRef(0); idx.current = i;
  useEffect(() => {
    if (slides.length < 2) return undefined;
    const t = setInterval(() => {
      const n = (idx.current + 1) % slides.length;
      setI(n);
      if (ref.current) ref.current.scrollTo({ x: n * width, animated: true });
    }, 5000);
    return () => clearInterval(t);
  }, [slides.length, width]);
  return (
    <View>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}>
        {slides.map((s, k) => <View key={k} style={{ width, height, paddingHorizontal: 12 }}>{s}</View>)}
      </ScrollView>
      {slides.length > 1 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          {slides.map((_, k) => <View key={k} style={{ width: k === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: k === i ? C.brand : '#d9d9d9' }} />)}
        </View>
      ) : null}
    </View>
  );
}
