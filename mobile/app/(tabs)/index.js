import React, { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../../components/ScaledText';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppContext';
import { api, imageUrl } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { C } from '../../lib/theme';
import { activeSeason } from '../../lib/season';
import { CenterTitle, Chip, ErrorBox, Loading, Page, Section } from '../../components/ui';
import HeaderActions from '../../components/HeaderActions';
import ProductGrid from '../../components/ProductGrid';
import ProductRow from '../../components/ProductRow';
import HomeHero from '../../components/HomeHero';
import PromoBanner from '../../components/PromoBanner';
import Lights from '../../components/Lights';
import SeasonBanner from '../../components/SeasonBanner';

const HERO = 290;          // banner height under the floating header
const HEADER_BELOW = 100;  // space the header takes (below the status bar) before the banner's own content starts

/** A header tab: white on the banner, dark once the page has scrolled and the header turns white. */
function HTab({ label, active, dark, onPress }) {
  const color = dark ? (active ? C.ink : C.muted) : (active ? '#fff' : 'rgba(255,255,255,0.85)');
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 11, paddingVertical: 7, alignItems: 'center' }}>
      <Text style={{ color, fontWeight: active ? '800' : '600', fontSize: 13.5 }}>{label}</Text>
      <View style={{ height: 2.5, width: 20, borderRadius: 2, marginTop: 4, backgroundColor: active ? (dark ? C.brand : '#fff') : 'transparent' }} />
    </Pressable>
  );
}

/** A shortcut tile: a product photo with a dark label under it. */
function Tile({ image, label, onPress, w }) {
  return (
    <Pressable onPress={onPress} style={{ width: w, marginRight: 6 }}>
      <View style={{ height: w * 1.05, backgroundColor: '#f1f1f1', borderTopLeftRadius: 5, borderTopRightRadius: 5, overflow: 'hidden' }}>
        {image ? <Image source={{ uri: imageUrl(image) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} /> : null}
      </View>
      <View style={{ height: 40, backgroundColor: '#3a3a3c', borderBottomLeftRadius: 5, borderBottomRightRadius: 5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
        <Text numberOfLines={2} style={{ color: '#fff', fontWeight: '800', fontSize: 11.5, textAlign: 'center' }}>{label}</Text>
      </View>
    </Pressable>
  );
}

export default function Home() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { settings, fmt, refreshSettings, user, isAdmin } = useApp();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api('/api/home-feed', { auth: false }));
  const { data: all, refresh: refreshAll } = useLoad(() => api('/api/products', { auth: false }));
  const [stuck, setStuck] = useState(false);       // header turns white after the banner scrolls away
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const sn = activeSeason(settings, isAdmin);
  const list = Array.isArray(all) ? all : [];
  const deals = list.filter((p) => p.wasPriceUSD > p.priceUSD && (p.wasPriceUSD - p.priceUSD) / p.wasPriceUSD >= 0.05);
  const gifts = data ? [...deals, ...data.featured.filter((p) => !deals.some((d) => d.id === p.id))].slice(0, 8) : [];
  const foryou = (() => {
    const seen = new Set(), out = [];
    for (const p of [...(data ? data.trending : []), ...(data ? data.newest : []), ...list]) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
    return out;
  })();
  const free = settings.freeShippingOverUSD > 0;
  const top = insets.top;
  const go = (params) => router.push({ pathname: '/shop', params });

  // shortcut tiles, each with a real product photo
  const byRating = [...list].sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const cheapest = [...list].sort((a, b) => a.priceUSD - b.priceUSD);
  const newest = data && data.newest && data.newest.length ? data.newest : list;
  const tiles = [
    { label: 'New in', image: newest[0] && newest[0].image, params: { sort: 'newest', category: '' } },
    { label: 'Top rated', image: byRating[0] && byRating[0].image, params: { sort: 'rating', category: '' } },
    { label: 'Best prices', image: cheapest[0] && cheapest[0].image, params: { sort: 'price-asc', category: '' } },
    { label: sn ? 'Gift ideas' : 'Featured', image: (data && data.featured[0] && data.featured[0].image) || (list[0] && list[0].image), params: { sort: 'featured', category: '' } }
  ];
  const tileW = Math.floor((width - 20 - 6 * 3) / 4);

  // category pictures: the first product of each category
  const catImg = (c) => { const p = list.find((x) => x.category === c); return p ? p.image : null; };
  const cw = Math.floor((width - 16) / 5);

  const onScroll = (e) => {
    const y = e.nativeEvent.contentOffset.y;
    const s = y > HERO - top - HEADER_BELOW;
    if (s !== stuck) setStuck(s);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      {focused ? <StatusBar style={stuck ? 'dark' : 'light'} /> : null}
      <Page onScroll={onScroll} scrollEventThrottle={32}
        onRefresh={() => { refreshSettings(); refresh(); refreshAll(); }} refreshing={refreshing}
        contentStyle={{ backgroundColor: '#fff', paddingBottom: 30 }}>
        {/* the banner, full width, runs up behind the header */}
        <HomeHero height={top + HERO}>
          {[
            sn ? <SeasonBanner key="season" sn={sn} live={!!settings.seasonLive} onShop={() => go({ category: '' })} full padTop={top + HEADER_BELOW} /> : null,
            free ? <PromoBanner key="free" kind="delivery" label="ZUPA DELIVERY" title="Free delivery" line={`on orders over ${fmt(settings.freeShippingOverUSD)}`} onPress={() => go({ category: '' })} padTop={top + HEADER_BELOW} /> : null,
            <PromoBanner key="brand" kind="brand" label="NEW ARRIVALS" title={'Fresh finds,\nevery week'} line="Your everyday shopping destination" onPress={() => go({ sort: 'newest', category: '' })} padTop={top + HEADER_BELOW} />
          ].filter(Boolean)}
        </HomeHero>

        {/* shortcut tiles */}
        {list.length ? (
          <View style={{ flexDirection: 'row', paddingHorizontal: 10, marginTop: 8 }}>
            {tiles.map((t) => <Tile key={t.label} w={tileW} image={t.image} label={t.label} onPress={() => go(t.params)} />)}
          </View>
        ) : null}

        {/* category pictures, five to a row */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, marginTop: 14 }}>
          {settings.categories.map((c) => (
            <Pressable key={c} onPress={() => go({ category: c })} style={{ width: cw, alignItems: 'center', marginBottom: 12 }}>
              <View style={{ width: cw - 14, height: cw - 14, borderRadius: 16, backgroundColor: '#f3f3f3', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {catImg(c)
                  ? <Image source={{ uri: imageUrl(catImg(c)) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize" fadeDuration={0} />
                  : <Ionicons name="pricetag-outline" size={22} color={C.muted} />}
              </View>
              <Text numberOfLines={2} style={{ textAlign: 'center', fontSize: 10.5, color: C.ink2, marginTop: 5, paddingHorizontal: 1, minHeight: 28 }}>{c}</Text>
            </Pressable>
          ))}
        </View>

        {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
          <>
            {deals.length ? (
              <Section title="Deals" right={<Chip label="See all" onPress={() => go({ sort: 'price-asc', category: '' })} />} style={{ marginTop: 8 }}>
                <ProductRow products={deals} />
              </Section>
            ) : null}
            {sn && gifts.length ? (
              <Section title="Christmas gift ideas" right={<Chip label="See all" onPress={() => go({ category: '' })} />} style={{ marginTop: 14 }}>
                <ProductRow products={gifts} />
              </Section>
            ) : null}
            <CenterTitle>Recommended for you</CenterTitle>
            <ProductGrid products={foryou} />
          </>
        )}
      </Page>

      {/* floating header: transparent over the banner, white after scrolling */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
        {!stuck ? <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top + 110 }} /> : null}
        <View style={{ paddingTop: top + 6, backgroundColor: stuck ? '#fff' : 'transparent', borderBottomWidth: stuck ? 1 : 0, borderBottomColor: C.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
            <Pressable onPress={() => router.push(user ? '/account' : '/login')} accessibilityLabel="Account">
              <Image source={require('../../assets/logo.png')} style={{ width: 36, height: 36 }} resizeMode="contain" />
            </Pressable>
            <Pressable onPress={() => router.push('/shop')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1.5, borderColor: C.brand, paddingLeft: 12 }}>
              <Ionicons name="search" size={17} color={C.muted} />
              <Text numberOfLines={1} style={{ flex: 1, color: C.muted, fontSize: 13, marginLeft: 8 }}>Search products</Text>
              <View style={{ width: 52, height: 34, marginRight: 1.5, borderRadius: 17, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="search" size={18} color="#fff" />
              </View>
            </Pressable>
            <View style={{ marginRight: -12 }}><HeaderActions light={!stuck} /></View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 6, marginTop: 2 }}>
            <HTab label="All" active dark={stuck} onPress={() => {}} />
            {settings.categories.map((c) => <HTab key={c} label={c} dark={stuck} onPress={() => go({ category: c })} />)}
          </ScrollView>
          {sn ? <Lights /> : null}
        </View>
      </View>
    </View>
  );
}
