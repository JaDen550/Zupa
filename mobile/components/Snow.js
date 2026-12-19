import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';

/** Gentle snowfall over the whole app. Far flakes are small and slow, near ones are big and faint, and they sway. Touches pass straight through. */
export default function Snow({ count = 28 }) {
  const { width, height } = Dimensions.get('window');
  const [reduced, setReduced] = useState(false);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {}); }, []);

  const flakes = useMemo(() => Array.from({ length: count }, () => {
    const z = Math.pow(Math.random(), 1.4);                 // 0 = far, 1 = near
    return {
      x: Math.random() * width, size: 3 + z * 10, a: z > 0.8 ? 0.5 : 0.55 + z * 0.4,
      dur: 15000 - z * 8500 + Math.random() * 3000, delay: Math.random() * 10000,
      sway: 8 + Math.random() * 26, swayDur: 2600 + Math.random() * 2400,
      y: new Animated.Value(0), s: new Animated.Value(0)
    };
  }), [count, width]);

  useEffect(() => {
    if (reduced) return undefined;
    const runs = flakes.map((f) => Animated.parallel([
      Animated.sequence([Animated.delay(f.delay), Animated.loop(Animated.timing(f.y, { toValue: 1, duration: f.dur, easing: Easing.linear, useNativeDriver: true }))]),
      Animated.loop(Animated.sequence([
        Animated.timing(f.s, { toValue: 1, duration: f.swayDur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(f.s, { toValue: 0, duration: f.swayDur, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ]))
    ]));
    runs.forEach((r) => r.start());
    return () => runs.forEach((r) => r.stop());
  }, [flakes, reduced]);

  if (reduced) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {flakes.map((f, i) => (
        <Animated.View key={i} style={{
          position: 'absolute', left: f.x, top: -20, width: f.size, height: f.size, borderRadius: f.size / 2,
          backgroundColor: '#ffffff', opacity: f.a, borderWidth: 0.8, borderColor: 'rgba(110,165,240,0.55)',
          transform: [
            { translateY: f.y.interpolate({ inputRange: [0, 1], outputRange: [-20, height + 30] }) },
            { translateX: f.s.interpolate({ inputRange: [0, 1], outputRange: [-f.sway, f.sway] }) }
          ]
        }} />
      ))}
    </View>
  );
}
