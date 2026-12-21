import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '../../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { C, R } from '../../lib/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, ErrorBox, Loading, Page } from '../../components/ui';
import ProductGrid from '../../components/ProductGrid';

const SORTS = [
  { v: 'featured', l: 'Featured' }, { v: 'newest', l: 'Newest' },
  { v: 'price-asc', l: 'Price: low' }, { v: 'price-desc', l: 'Price: high' }, { v: 'rating', l: 'Top rated' }
];

export default function Shop() {
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { settings } = useApp();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('featured');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  // jump to a category when arriving from the home screen
  useEffect(() => { if (params.sort) setSort(String(params.sort)); }, [params.sort]);
  useEffect(() => { if (params.category !== undefined) setCategory(String(params.category || '')); }, [params.category]);
  useEffect(() => { if (params.q) { setSearch(String(params.q)); setCategory(''); api('/api/search-log', { method: 'POST', auth: false, body: { term: String(params.q) } }).catch(() => {}); } }, [params.q]);

  const load = async (isRefresh) => {
    if (isRefresh) setRefreshing(true);
    try {
      const qs = new URLSearchParams({ search: search.trim(), category, sort }).toString();
      setList(await api('/api/products?' + qs, { auth: false })); setError('');
    } catch (e) { setError(e.message); } finally { setRefreshing(false); }
  };

  // debounce typing
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, sort]);

  const SIDE = 88;
  const { width: screenW } = useWindowDimensions();
  const sideCats = [{ id: '', label: 'All' }, ...settings.categories.map((c) => ({ id: c, label: c }))];

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      {/* search */}
      <View style={{ backgroundColor: '#fff', paddingTop: insets.top + 8, paddingBottom: 8 }}>
        <View style={{ marginHorizontal: 12, height: 40, backgroundColor: '#f3f3f3', borderRadius: 20, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
          <Ionicons name="search" size={17} color={C.muted} />
          <TextInput
            value={search} onChangeText={setSearch} placeholder="Search products" placeholderTextColor="#9a9a9a"
            returnKeyType="search" onSubmitEditing={() => { if (search.trim().length > 1) api('/api/search-log', { method: 'POST', auth: false, body: { term: search.trim() } }).catch(() => {}); }}
            style={{ flex: 1, paddingVertical: 0, paddingHorizontal: 8, fontSize: 13.5, color: C.ink }}
          />
          {search ? <Ionicons name="close-circle" size={18} color={C.muted} onPress={() => setSearch('')} /> : null}
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: C.line }} />

      <View style={{ flex: 1, flexDirection: 'row' }}>
        {/* left: category list, like the Shein Categories tab */}
        <View style={{ width: SIDE, flexGrow: 0, flexShrink: 0, backgroundColor: '#f6f6f6' }}>
        <ScrollView showsVerticalScrollIndicator={false}>
          {sideCats.map((c) => {
            const on = category === c.id;
            return (
              <Pressable key={c.id || 'all'} onPress={() => setCategory(c.id)} style={{ backgroundColor: on ? '#fff' : 'transparent', paddingVertical: 15, paddingHorizontal: 8, justifyContent: 'center' }}>
                {on ? <View style={{ position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, backgroundColor: C.brand, borderTopRightRadius: 2, borderBottomRightRadius: 2 }} /> : null}
                <Text style={{ textAlign: 'center', fontSize: 12, lineHeight: 16, fontWeight: on ? '800' : '500', color: on ? C.brandD : C.ink2 }}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        </View>

        {/* right: sort row and products */}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Page onRefresh={() => load(true)} refreshing={refreshing} stickyHeaderIndices={[0]} contentStyle={{ backgroundColor: '#fff', paddingBottom: 24 }}>
            <View style={{ backgroundColor: '#fff', paddingTop: 8, paddingBottom: 6 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, gap: 6 }}>
                {SORTS.map((s) => (
                  <Pressable key={s.v} onPress={() => setSort(s.v)} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: sort === s.v ? C.ink : '#f3f3f3' }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: sort === s.v ? '#fff' : C.ink2 }}>{s.l}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            {error ? <ErrorBox message={error} onRetry={() => load()} />
              : !list ? <Loading />
              : !list.length ? <Empty icon="search-outline" title="No products found" text="Try a different search or category." />
              : (
                <>
                  <Text style={{ paddingHorizontal: 10, color: C.muted, marginBottom: 8, fontSize: 11.5 }}>{category || 'All'} · {list.length} item{list.length === 1 ? '' : 's'}</Text>
                  <ProductGrid products={list} width={screenW - SIDE} />
                </>
              )}
          </Page>
        </View>
      </View>
    </View>
  );
}
