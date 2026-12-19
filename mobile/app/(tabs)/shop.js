import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { C, R } from '../../lib/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, ErrorBox, Loading, Page, TextTab } from '../../components/ui';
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

  return (
    <Page onRefresh={() => load(true)} refreshing={refreshing} stickyHeaderIndices={[0]} contentStyle={{ backgroundColor: '#fff' }}>
      <View style={{ backgroundColor: '#fff', paddingTop: insets.top + 8, zIndex: 5 }}>
        <View style={{ marginHorizontal: 12, height: 42, backgroundColor: '#f3f3f3', borderRadius: 21, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
          <Ionicons name="search" size={18} color={C.muted} />
          <TextInput
            value={search} onChangeText={setSearch} placeholder="Search products" placeholderTextColor="#9a9a9a"
            returnKeyType="search" onSubmitEditing={() => { if (search.trim().length > 1) api('/api/search-log', { method: 'POST', auth: false, body: { term: search.trim() } }).catch(() => {}); }}
            style={{ flex: 1, paddingVertical: 0, paddingHorizontal: 8, fontSize: 15, color: C.ink }}
          />
          {search ? <Ionicons name="close-circle" size={18} color={C.muted} onPress={() => setSearch('')} /> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 6, marginTop: 4 }}>
          <TextTab label="All" active={!category} onPress={() => setCategory('')} />
          {settings.categories.map((c) => <TextTab key={c} label={c} active={category === c} onPress={() => setCategory(c)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}>
          {SORTS.map((s) => (
            <Pressable key={s.v} onPress={() => setSort(s.v)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 4, backgroundColor: sort === s.v ? C.ink : '#f3f3f3' }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: sort === s.v ? '#fff' : C.ink2 }}>{s.l}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={{ height: 1, backgroundColor: C.line }} />
      </View>

      {error ? <ErrorBox message={error} onRetry={() => load()} />
        : !list ? <Loading />
        : !list.length ? <Empty icon="search-outline" title="No products found" text="Try a different search or category." />
        : (
          <>
            <Text style={{ paddingHorizontal: 12, color: C.muted, marginVertical: 10, fontSize: 12.5 }}>{list.length} product{list.length === 1 ? '' : 's'}</Text>
            <ProductGrid products={list} />
          </>
        )}
    </Page>
  );
}
