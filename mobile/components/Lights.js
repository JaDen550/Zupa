import React, { useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, View } from 'react-native';

const COLORS = ['#ef4444', '#fbbf24', '#22c55e', '#38bdf8'];

/** A string of Christmas lights that twinkle in two alternating groups. */
export default function Lights() {
  const { width } = Dimensions.get('window');
  const n = Math.max(8, Math.round(width / 34));
  const a = useRef(new Animated.Value(1)).current;
  const b = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const loop = (v, from, to) => Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: to, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: from, duration: 1300, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
    ]));
    const x = loop(a, 1, 0.35), y = loop(b, 0.35, 1);
    x.start(); y.start();
    return () => { x.stop(); y.stop(); };
  }, [a, b]);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: -16, height: 30, zIndex: 3 }}>
      <View style={{ position: 'absolute', top: 3, left: 0, right: 0, height: 2, backgroundColor: '#2a2a2e', opacity: 0.8 }} />
      {Array.from({ length: n }, (_, i) => {
        const c = COLORS[i % 4], x = (i + 0.5) * (width / n), sag = Math.sin(((i + 0.5) / n) * Math.PI * (n / 4)) * 4;
        return (
          <Animated.View key={i} style={{ position: 'absolute', left: x - 6, top: 5 + Math.abs(sag), opacity: i % 2 ? b : a, alignItems: 'center' }}>
            <View style={{ width: 5, height: 4, backgroundColor: '#2a2a2e', borderRadius: 1 }} />
            <View style={{ width: 12, height: 15, borderRadius: 7, backgroundColor: c, shadowColor: c, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 }, elevation: 4 }}>
              <View style={{ position: 'absolute', left: 3, top: 3, width: 3, height: 5, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.75)' }} />
            </View>
          </Animated.View>
        );
      })}
    </View>
  );
}
