import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, View } from 'react-native';
import { Text } from './ScaledText';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Defs, LinearGradient as SvgGrad, Path, Stop } from 'react-native-svg';
import ChristmasTree from './ChristmasTree';
import { fmtSeasonEnd } from '../lib/season';

const BOKEH = [[4, 10, 34, 0.2], [34, 62, 22, 0.18], [46, 6, 18, 0.2], [58, 52, 30, 0.16], [70, 14, 24, 0.2]];

/** Compact Christmas banner for the home carousel: icy sky, snowy hills, a lit tree, the sale code and a Shop link. Fills the height its parent gives it. */
export default function SeasonBanner({ sn, live, onShop, full = false, padTop = 14 }) {
  const sway = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.sequence([
      Animated.timing(sway, { toValue: 1, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(sway, { toValue: 0, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
    ]));
    l.start(); return () => l.stop();
  }, [sway]);

  return (
    <Pressable onPress={onShop} accessibilityRole="button" accessibilityLabel={sn.headline} style={{ flex: 1, borderRadius: full ? 0 : 14, overflow: 'hidden' }}>
      <LinearGradient colors={['#22c1ee', '#3b82f6', '#6d5ae6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, paddingTop: full ? padTop : 14, paddingLeft: 16, paddingRight: 12, justifyContent: full ? 'center' : 'flex-start', paddingBottom: full ? 34 : 0 }}>
        {BOKEH.map(([l, t, s, o], i) => (
          <View key={i} pointerEvents="none" style={{ position: 'absolute', left: `${l}%`, top: `${t}%`, width: s, height: s, borderRadius: s / 2, backgroundColor: '#fff', opacity: o }} />
        ))}
        <View style={{ maxWidth: '62%' }}>
          <Text numberOfLines={2} style={{ color: '#fff', fontSize: 19, fontWeight: '900', lineHeight: 23 }}>{sn.headline}</Text>
          <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.95)', marginTop: 3, fontSize: 12 }}>
            {!live ? 'Preview only. ' : ''}{sn.subline || (sn.end ? 'Offer ends ' + fmtSeasonEnd(sn.end) : '')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 9 }}>
            {sn.couponCode ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1.3, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.85)', backgroundColor: 'rgba(12,25,70,0.28)', borderRadius: 9, paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14, letterSpacing: 0.8 }}>{sn.couponCode}</Text>
                <Text style={{ backgroundColor: '#fbbf24', color: '#4a3200', fontWeight: '800', fontSize: 10.5, borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' }}>{sn.couponPercent}% OFF</Text>
              </View>
            ) : null}
            <View style={{ backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 11, paddingVertical: 6 }}>
              <Text style={{ color: '#1d4ed8', fontWeight: '800', fontSize: 12.5 }}>Shop the sale</Text>
            </View>
          </View>
        </View>

        <Svg pointerEvents="none" width="100%" height={26} viewBox="0 0 400 40" preserveAspectRatio="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
          <Defs>
            <SvgGrad id="h1" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#e9f2ff" /><Stop offset="1" stopColor="#9dbdf0" /></SvgGrad>
            <SvgGrad id="h2" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#ffffff" /><Stop offset="1" stopColor="#c9defa" /></SvgGrad>
          </Defs>
          <Path d="M0 20C50 4 110 6 165 17S270 30 335 13S385 9 400 15V40H0Z" fill="url(#h1)" />
          <Path d="M0 30C70 17 130 21 190 28S310 36 400 22V40H0Z" fill="url(#h2)" />
        </Svg>
        <Animated.View pointerEvents="none" renderToHardwareTextureAndroid style={{ position: 'absolute', right: 6, bottom: full ? 10 : 6, transform: [{ rotate: sway.interpolate({ inputRange: [0, 1], outputRange: ['-0.9deg', '0.9deg'] }) }] }}>
          <ChristmasTree width={full ? 118 : 92} />
        </Animated.View>
      </LinearGradient>
    </Pressable>
  );
}
