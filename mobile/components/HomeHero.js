import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';

/** Full-width banner slides at the top of Home. The header floats over it. Slides itself every 5 seconds. */
export default function HomeHero({ height, children }) {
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
    <View style={{ height, backgroundColor: '#1f2124' }}>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}>
        {slides.map((s, k) => <View key={k} style={{ width, height }}>{s}</View>)}
      </ScrollView>
      {slides.length > 1 ? (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: 8, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 }}>
          {slides.map((_, k) => <View key={k} style={{ width: k === i ? 14 : 5, height: 5, borderRadius: 3, backgroundColor: k === i ? '#fff' : 'rgba(255,255,255,0.55)' }} />)}
        </View>
      ) : null}
    </View>
  );
}
