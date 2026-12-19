import React, { useState } from 'react';
import { Image, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../../components/ScaledText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { api, imageUrl } from '../../lib/api';
import { useLoad } from '../../lib/hooks';
import { dealPct, stars, fmtDay } from '../../lib/format';
import { C, R } from '../../lib/theme';
import { Button, Card, ErrorBox, Field, Loading, Page, Section, Stepper } from '../../components/ui';

export default function ProductScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [pic, setPic] = useState(0);
  const { fmt, fmt2, addToCart, wishlist, toggleWish, user, toast, settings } = useApp();
  const { data: p, error, loading, reload } = useLoad(() => api('/api/products/' + id, { auth: false }), [id]);
  const [qty, setQty] = useState(1);
  const [size, setSize] = useState('');
  const [shown, setShown] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [posting, setPosting] = useState(false);
  const [reviewErr, setReviewErr] = useState('');

  if (loading) return <Loading />;
  if (error || !p) return <ErrorBox message={error || 'Product not found.'} onRetry={reload} />;

  const wished = wishlist.includes(p.id);
  const out = p.stock <= 0;
  const alreadyReviewed = user && p.reviews.some((r) => r.userId === user.id);

  const addNow = (go) => {
    if (Array.isArray(p.sizes) && p.sizes.length && !size) { toast('Please choose a size first.'); return; }
    addToCart(p.id, qty, size); setQty(1);
    if (go) router.push('/cart');
  };

  const submitReview = async () => {
    setReviewErr('');
    if (!rating) return setReviewErr('Please choose a star rating.');
    setPosting(true);
    try {
      await api(`/api/products/${p.id}/reviews`, { method: 'POST', body: { rating, comment } });
      toast('Thanks for your review!'); setRating(0); setComment(''); reload();
    } catch (e) { setReviewErr(e.message); } finally { setPosting(false); }
  };

  return (
    <>
      <Stack.Screen options={{
        title: p.name,
        headerRight: () => (
          <Ionicons name={wished ? 'heart' : 'heart-outline'} size={24} color={wished ? C.red : C.brandD} onPress={() => toggleWish(p.id)} />
        )
      }} />
      <Page contentStyle={{ paddingBottom: 110 }}>
        {/* full-width photos you swipe through, with a 1/4 counter (as on Shein) */}
        {(() => {
          const pics = [p.image, ...(Array.isArray(p.gallery) ? p.gallery : [])].filter(Boolean);
          const h = Math.min(Math.round(width * 1.18), 560);
          return (
            <View>
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => setPic(Math.round(e.nativeEvent.contentOffset.x / width))}>
                {pics.map((src) => <Image key={src} source={{ uri: imageUrl(src) }} style={{ width, height: h, backgroundColor: '#f3f3f3' }} resizeMode="cover" />)}
              </ScrollView>
              {pics.length > 1 ? (
                <View style={{ position: 'absolute', right: 12, bottom: 12, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '700' }}>{Math.min(pic + 1, pics.length)}/{pics.length}</Text>
                </View>
              ) : null}
            </View>
          );
        })()}
        <View style={{ padding: 14 }}>
          <Text style={{ color: C.muted, fontWeight: '600', fontSize: 12 }}>{p.category}</Text>
          <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink, marginTop: 2, lineHeight: 22 }}>{p.name}</Text>
          <Text style={{ color: C.gold, fontSize: 13, marginTop: 4 }}>
            {stars(p.rating)} <Text style={{ color: C.ink2 }}>{p.reviewCount ? `${p.rating} (${p.reviewCount})` : 'No reviews yet'}</Text>
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 10 }}>
            <Text style={{ fontSize: 22, fontWeight: '900', color: p.wasPriceUSD > p.priceUSD ? '#e11d2e' : C.brandD }}>{fmt(p.priceUSD)}</Text>
            {p.wasPriceUSD > p.priceUSD ? (
              <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                <Text style={{ textDecorationLine: 'line-through' }}>{fmt(p.wasPriceUSD)}</Text>{'  '}
                <Text style={{ color: '#fff', backgroundColor: '#dc2626', fontWeight: '800', overflow: 'hidden' }}> -{dealPct(p)}% </Text>
              </Text>
            ) : null}
            {p.unit ? <Text style={{ color: C.muted, fontSize: 12.5, fontWeight: '600' }}>per {p.unit}</Text> : null}
            <Text style={{ color: C.muted, fontSize: 12.5 }}>{fmt2(p.priceUSD)}</Text>
          </View>
          {p.unit ? (
            <View style={{ marginTop: 10, padding: 12, borderRadius: R.m, backgroundColor: C.brandL }}>
              <Text style={{ color: C.ink2, fontSize: 12.5 }}><Text style={{ fontWeight: '800' }}>Sold per {p.unit}</Text> · 1 {p.unit} = {p.unitQty || 1} pieces. You are buying the whole {p.unit}, not single pieces.</Text>
            </View>
          ) : null}
          <Text style={{ color: C.muted, fontSize: 12.5, marginTop: 4 }}>{settings.freeShippingOverUSD > 0 ? `Incl. all taxes · Free delivery on orders of ${fmt(settings.freeShippingOverUSD)} or more` : 'Incl. all taxes'}</Text>
          <Text style={{ marginTop: 6, fontWeight: '700', color: out ? C.red : p.stock <= 5 ? C.amber : C.ok }}>
            {out ? 'Out of stock' : p.stock <= 5 ? 'Only a few left' : 'In stock'}
          </Text>
          <Text style={{ color: C.ink2, lineHeight: 20, marginTop: 12, fontSize: 13.5 }}>{p.description}</Text>

          {!out && Array.isArray(p.sizes) && p.sizes.length ? (
            <View style={{ marginTop: 16 }}>
              <Text style={{ color: C.muted, marginBottom: 8 }}>Size: <Text style={{ fontWeight: '800', color: C.ink }}>{size || 'Select a size'}</Text></Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {p.sizes.map((z) => (
                  <Pressable key={z} onPress={() => setSize(z)} accessibilityLabel={'Size ' + z}
                    style={{ minWidth: 46, height: 40, paddingHorizontal: 10, borderRadius: R.s, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center',
                      borderColor: size === z ? C.brand : C.line, backgroundColor: size === z ? C.brand : '#fff' }}>
                    <Text style={{ fontWeight: '800', color: size === z ? '#fff' : C.ink2 }}>{z}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {!out ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18 }}>
              <Text style={{ color: C.muted }}>Quantity</Text>
              <Stepper value={qty} onChange={setQty} max={p.stock} />
            </View>
          ) : null}
        </View>

        <Section title={`Reviews (${p.reviewCount})`}>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            {p.reviews.map((r) => (
              <Card key={r.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '700', color: C.ink }}>{r.userName}</Text>
                  <Text style={{ color: C.muted, fontSize: 12.5 }}>{fmtDay(r.createdAt)}</Text>
                </View>
                <Text style={{ color: C.gold, marginVertical: 3 }}>{stars(r.rating)}</Text>
                {r.comment ? <Text style={{ color: C.ink2 }}>{r.comment}</Text> : null}
              </Card>
            ))}

            {!user ? (
              <Card><Button title="Sign in to write a review" variant="outline" small onPress={() => router.push('/login')} /></Card>
            ) : alreadyReviewed ? null : (
              <Card>
                <Text style={{ fontWeight: '800', marginBottom: 8 }}>Write a review</Text>
                <View style={{ flexDirection: 'row', marginBottom: 10 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable key={n} onPress={() => setRating(n)} hitSlop={4}>
                      <Ionicons name={n <= rating ? 'star' : 'star-outline'} size={30} color={C.gold} />
                    </Pressable>
                  ))}
                </View>
                <Field placeholder="Share your experience (optional)" value={comment} onChangeText={setComment} multiline autoCapitalize="sentences" />
                {reviewErr ? <Text style={{ color: C.red, marginBottom: 8 }}>{reviewErr}</Text> : null}
                <Button title="Post review" onPress={submitReview} loading={posting} small />
              </Card>
            )}
          </View>
        </Section>

        {p.related?.length ? (
          <Section title="You may also like">
            <View style={{ paddingHorizontal: 16, gap: 10 }}>
              {p.related.map((x) => (
                <Card key={x.id} onPress={() => router.push('/product/' + x.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 }}>
                  <Image source={{ uri: imageUrl(x.image) }} style={{ width: 56, height: 56, borderRadius: R.s, backgroundColor: C.brandXL }} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontWeight: '700', color: C.ink }}>{x.name}</Text>
                    <Text style={{ color: C.brandD, fontWeight: '800' }}>{fmt(x.priceUSD)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={C.muted} />
                </Card>
              ))}
            </View>
          </Section>
        ) : null}
      </Page>
      {/* sticky bottom bar, as on Shein */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 10) }}>
        <Pressable onPress={() => toggleWish(p.id)} accessibilityLabel="Save to wishlist"
          style={{ width: 48, height: 48, borderRadius: 10, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={wished ? 'heart' : 'heart-outline'} size={22} color={wished ? C.red : C.ink} />
        </Pressable>
        {out ? (
          <View style={{ flex: 1, height: 48, borderRadius: 10, backgroundColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontWeight: '800', color: C.muted }}>Sold out</Text>
          </View>
        ) : (
          <>
            <Pressable onPress={() => addNow(false)} style={{ flex: 1, height: 48, borderRadius: 10, borderWidth: 1.5, borderColor: C.ink, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}>
              <Ionicons name="bag-add-outline" size={19} color={C.ink} />
              <Text style={{ fontWeight: '800', color: C.ink }}>Add to cart</Text>
            </Pressable>
            <Pressable onPress={() => addNow(true)} style={{ flex: 1, height: 48, borderRadius: 10, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontWeight: '800', color: '#fff' }}>Buy now</Text>
            </Pressable>
          </>
        )}
      </View>
    </>
  );
}
