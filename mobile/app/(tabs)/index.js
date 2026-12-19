import React from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Text } from '../../components/ScaledText';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { C } from '../../lib/theme';
import { activeSeason } from '../../lib/season';
import { CenterTitle, Chip, ErrorBox, Loading, Page, Section, TextTab } from '../../components/ui';
import HeaderActions from '../../components/HeaderActions';
import ProductGrid from '../../components/ProductGrid';
import ProductRow from '../../components/ProductRow';
import Carousel from '../../components/Carousel';
import Lights from '../../components/Lights';
import SeasonBanner from '../../components/SeasonBanner';

const CAT_ICON = {
  Electronics: 'phone-portrait-outline', Fashion: 'shirt-outline', 'Food & Agro': 'nutrition-outline',
  'Home & Craft': 'home-outline', Beauty: 'sparkles-outline', Sports: 'basketball-outline', 'TBT (The Bold Tribe)': 'flame-outline'
};

export default function Home() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { settings, fmt, refreshSettings, user, isAdmin } = useApp();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api('/api/home-feed', { auth: false }));
  const { data: all, refresh: refreshAll } = useLoad(() => api('/api/products', { auth: false }));
  const sn = activeSeason(settings, isAdmin);
  const list = Array.isArray(all) ? all : [];
  // products whose price dropped by at least 5% (the Deals row only appears when there are some)
  const deals = list.filter((p) => p.wasPriceUSD > p.priceUSD && (p.wasPriceUSD - p.priceUSD) / p.wasPriceUSD >= 0.05);
  const gifts = data ? [...deals, ...data.featured.filter((p) => !deals.some((d) => d.id === p.id))].slice(0, 8) : [];
  // "Recommended for you": what people are looking at first, then everything else
  const foryou = (() => {
    const seen = new Set(), out = [];
    for (const p of [...(data ? data.trending : []), ...(data ? data.newest : []), ...list]) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
    return out;
  })();
  const free = settings.freeShippingOverUSD > 0;

  return (
    <Page onRefresh={() => { refreshSettings(); refresh(); refreshAll(); }} refreshing={refreshing} stickyHeaderIndices={[0]} contentStyle={{ backgroundColor: '#fff' }}>
      {/* sticky top: logo, search, alerts, and the category tabs */}
      <View style={{ backgroundColor: '#fff', paddingTop: insets.top + 6, zIndex: 5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
          <Pressable onPress={() => router.push(user ? '/account' : '/login')} accessibilityLabel="Account">
            <Image source={require('../../assets/logo.png')} style={{ width: 36, height: 36 }} resizeMode="contain" />
          </Pressable>
          <Pressable onPress={() => router.push('/shop')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: C.brand, backgroundColor: '#fff', paddingLeft: 12 }}>
            <Ionicons name="search" size={17} color={C.muted} />
            <Text numberOfLines={1} style={{ flex: 1, color: C.muted, fontSize: 13, marginLeft: 8 }}>Search products</Text>
            <View style={{ width: 52, height: 40 - 6, marginRight: 1.5, borderRadius: 17, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="search" size={18} color="#fff" />
            </View>
          </Pressable>
          <View style={{ marginRight: -12 }}><HeaderActions /></View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 6, marginTop: 2 }}>
          <TextTab label="All" active strong onPress={() => {}} />
          {settings.categories.map((c) => <TextTab key={c} label={c} onPress={() => router.push({ pathname: '/shop', params: { category: c } })} />)}
        </ScrollView>
        {sn ? <Lights /> : null}
        <View style={{ height: 1, backgroundColor: C.line }} />
      </View>

      {/* banners */}
      <View style={{ marginTop: sn ? 26 : 12 }}>
        <Carousel height={158}>
          {[
            sn ? <SeasonBanner key="season" sn={sn} live={!!settings.seasonLive} onShop={() => router.push('/shop')} /> : null,
            free ? (
              <Pressable key="free" onPress={() => router.push('/shop')} style={{ flex: 1, borderRadius: 14, overflow: 'hidden' }}>
                <LinearGradient colors={['#b93a07', '#ea580c', '#fb923c']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, paddingLeft: 18, justifyContent: 'center' }}>
                  {/* soft rings and glow for depth */}
                  <View pointerEvents="none" style={{ position: 'absolute', right: -44, top: -50, width: 190, height: 190, borderRadius: 95, borderWidth: 26, borderColor: 'rgba(255,255,255,0.10)' }} />
                  <View pointerEvents="none" style={{ position: 'absolute', right: 40, bottom: -70, width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(251,191,36,0.28)' }} />
                  <View pointerEvents="none" style={{ position: 'absolute', right: 120, top: 14, width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.5)' }} />
                  <View pointerEvents="none" style={{ position: 'absolute', right: 22, top: 40, width: 78, height: 78, borderRadius: 39, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
                    <Ionicons name="bicycle" size={40} color={C.brandD} />
                  </View>
                  <View style={{ maxWidth: '62%' }}>
                    <Text style={{ color: '#fde68a', fontSize: 11.5, fontWeight: '800', letterSpacing: 1.6 }}>ZUPA DELIVERY</Text>
                    <Text style={{ color: '#fff', fontSize: 23, fontWeight: '900', marginTop: 2 }}>Free delivery</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.95)', marginTop: 1, fontSize: 13 }}>on orders over {fmt(settings.freeShippingOverUSD)}</Text>
                    <View style={{ alignSelf: 'flex-start', marginTop: 10, backgroundColor: '#1f2124', borderRadius: 8, paddingHorizontal: 13, paddingVertical: 6 }}>
                      <Text style={{ color: '#fbbf24', fontWeight: '800', fontSize: 12.5 }}>Shop now</Text>
                    </View>
                  </View>
                </LinearGradient>
              </Pressable>
            ) : null
          ].filter(Boolean)}
        </Carousel>
      </View>

      {/* category circles */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 10, paddingTop: 16 }}>
        {settings.categories.map((c) => (
          <Pressable key={c} onPress={() => router.push({ pathname: '/shop', params: { category: c } })} style={{ alignItems: 'center', width: 70 }}>
            <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: '#f6f6f6', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={CAT_ICON[c] || 'pricetag-outline'} size={22} color={C.ink} />
            </View>
            <Text numberOfLines={2} style={{ textAlign: 'center', fontSize: 10.5, color: C.ink2, marginTop: 5, paddingHorizontal: 2 }}>{c}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
        <>
          {deals.length ? (
            <Section title="Deals" right={<Chip label="See all" onPress={() => router.push('/shop')} />} style={{ marginTop: 20 }}>
              <ProductRow products={deals} />
            </Section>
          ) : null}
          {sn && gifts.length ? (
            <Section title="Christmas gift ideas" right={<Chip label="See all" onPress={() => router.push('/shop')} />} style={{ marginTop: 14 }}>
              <ProductRow products={gifts} />
            </Section>
          ) : null}
          <CenterTitle>Recommended for you</CenterTitle>
          <ProductGrid products={foryou} />
        </>
      )}
    </Page>
  );
}
