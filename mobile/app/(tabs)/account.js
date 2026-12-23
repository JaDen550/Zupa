import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { Text } from '../../components/ScaledText';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useApp } from '../../context/AppContext';
import { C, R } from '../../lib/theme';
import Avatar from '../../components/Avatar';
import { AVATARS } from '../../lib/avatars';
import { Button, Field, Page, PasswordField, passwordIssue } from '../../components/ui';
import { Sheet } from '../../components/PaymentModals';
import { api } from '../../lib/api';
import { openLegal } from '../../lib/legal';

/** One flat list row, Shein style: small outline icon, label, chevron, thin divider. */
function Item({ icon, label, onPress, sub, color, last }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.line, backgroundColor: '#fff' }}>
      <Ionicons name={icon} size={20} color={color || C.ink} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '600', color: color || C.ink, fontSize: 14.5 }}>{label}</Text>
        {sub ? <Text style={{ color: C.muted, fontSize: 12, marginTop: 1 }}>{sub}</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color="#b5b5b5" />
    </Pressable>
  );
}

/** A quick-access tile (Orders, Wishlist, ...). */
function Tile({ icon, label, count, onPress }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, alignItems: 'center', paddingVertical: 14, gap: 6 }}>
      <View>
        <Ionicons name={icon} size={24} color={C.ink} />
        {count ? <View style={{ position: 'absolute', top: -6, right: -12, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{count}</Text></View> : null}
      </View>
      <Text style={{ fontSize: 12, color: C.ink2, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const Group = ({ children, title }) => (
  <View style={{ marginTop: 8 }}>
    {title ? <Text style={{ fontSize: 12, fontWeight: '800', color: C.muted, letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 6 }}>{title}</Text> : null}
    <View style={{ borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line }}>{children}</View>
  </View>
);

export default function Account() {
  const router = useRouter();
  const { user, setUser, logout, isAdmin, currency, setCurrency, settings, wishlist, serverUrl, setServerUrl, toast } = useApp();
  const [url, setUrl] = useState(serverUrl);
  const [showServer, setShowServer] = useState(false);

  const [sheet, setSheet] = useState(null); // 'password' | 'delete' | 'profile'
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [pName, setPName] = useState(user?.name || '');
  const [pPhone, setPPhone] = useState(user?.phone || '');
  const [pCity, setPCity] = useState(user?.city || '');
  const [pAvatar, setPAvatar] = useState(user?.avatar || '');
  const [pDeals, setPDeals] = useState(user?.notifyDeals !== false);
  const [busy, setBusy] = useState(false);
  const closeSheet = () => { setSheet(null); setPw1(''); setPw2(''); };
  const run = async (fn, okMsg) => {
    setBusy(true);
    try { await fn(); if (okMsg) toast(okMsg); closeSheet(); }
    catch (e) { Alert.alert('Something went wrong', e.message); } finally { setBusy(false); }
  };
  const changePassword = () => {
    const issue = passwordIssue(pw2); if (issue) return Alert.alert('Weak password', issue);
    run(() => api('/api/auth/change-password', { method: 'POST', body: { current: pw1, next: pw2 } }), 'Password updated');
  };
  const saveProfile = () => run(async () => {
    const r = await api('/api/auth/profile', { method: 'PUT', body: { name: pName, phone: pPhone, city: pCity, avatar: '', notifyDeals: pDeals } });
    setUser(r.user);
  }, 'Profile updated');
  const deleteAccount = () => run(async () => {
    await api('/api/auth/account', { method: 'DELETE', body: { password: pw1 } });
    await logout();
  }, 'Your account has been deleted');
  const signOutOthers = () => run(() => api('/api/auth/logout-all', { method: 'POST' }), 'Signed out of all other devices');
  const signOut = () => Alert.alert('Sign out?', undefined, [
    { text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: logout }
  ]);

  const editProfile = () => { setPName(user.name || ''); setPPhone(user.phone || ''); setPCity(user.city || ''); setPAvatar(user.avatar || ''); setPDeals(user.notifyDeals !== false); setSheet('profile'); };
  return (
    <Page contentStyle={{ paddingBottom: 30 }}>
      {user ? (
        <Pressable onPress={editProfile} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 18, backgroundColor: '#fff' }}>
          <Avatar user={user} size={54} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>{user.name}</Text>
            <Text numberOfLines={1} style={{ color: C.muted, fontSize: 13, marginTop: 1 }}>{user.email}</Text>
            {isAdmin ? <Text style={{ color: C.purple, fontWeight: '800', fontSize: 11, marginTop: 3, letterSpacing: 0.5 }}>ADMINISTRATOR</Text> : null}
          </View>
          <Ionicons name="create-outline" size={20} color={C.muted} />
        </Pressable>
      ) : (
        <View style={{ padding: 16, backgroundColor: '#fff' }}>
          <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>Welcome to {settings.storeName}</Text>
          <Text style={{ color: C.muted, marginTop: 4, marginBottom: 14, fontSize: 13 }}>Sign in to check out, track orders and write reviews.</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={() => router.push('/login')} style={{ flex: 1, backgroundColor: C.brand, borderRadius: 8, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Sign in</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/register')} style={{ flex: 1, borderWidth: 1.5, borderColor: C.ink, borderRadius: 8, height: 42, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.ink, fontWeight: '800', fontSize: 14 }}>Register</Text>
            </Pressable>
          </View>
        </View>
      )}

      {user && !isAdmin ? (
        <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, marginTop: 1 }}>
          <Tile icon="receipt-outline" label="Orders" onPress={() => router.push('/orders')} />
          <Tile icon="heart-outline" label="Wishlist" count={wishlist.length} onPress={() => router.push('/wishlist')} />
          <Tile icon="notifications-outline" label="Alerts" onPress={() => router.push('/notifications')} />
        </View>
      ) : null}

      {isAdmin ? (
        <Group>
          <Item last icon="speedometer-outline" color={C.purple} label="Admin portal" sub="Dashboard, orders, payments, products" onPress={() => router.push('/admin')} />
        </Group>
      ) : null}

      {user ? (
        <Group title="Account">
          <Item icon="person-outline" label="Edit profile" onPress={editProfile} />
          <Item icon="key-outline" label="Change password" onPress={() => setSheet('password')} />
          <Item last icon="shield-checkmark-outline" label="Sign out of other devices" onPress={signOutOthers} />
        </Group>
      ) : null}

      {user ? (
        <Group>
          <Item last={isAdmin} icon="log-out-outline" label="Sign out" onPress={signOut} />
          {!isAdmin ? <Item last icon="trash-outline" label="Delete my account" color={C.red} onPress={() => setSheet('delete')} /> : null}
        </Group>
      ) : null}

      <Group title="About">
        <Item icon="shield-checkmark-outline" label="Privacy policy" onPress={() => openLegal('privacy')} />
        <Item last icon="document-text-outline" label="Terms of service" onPress={() => openLegal('terms')} />
      </Group>

      <Text style={{ textAlign: 'center', color: C.muted, fontSize: 11.5, marginTop: 18 }}>{settings.storeName} · v1.0.0</Text>
      <Sheet visible={sheet === 'profile'} title="Edit profile" onClose={closeSheet}>
        <Field label="Full name" value={pName} onChangeText={setPName} autoCapitalize="words" />
        <Field label="Phone" value={pPhone} onChangeText={setPPhone} keyboardType="phone-pad" />
        <Field label="City" value={pCity} onChangeText={setPCity} autoCapitalize="words" />
        <Pressable onPress={() => setPDeals(!pDeals)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <Ionicons name={pDeals ? 'checkbox' : 'square-outline'} size={24} color={C.brand} />
          <Text style={{ flex: 1, color: C.ink2 }}>Tell me when products I bought or looked at go on sale</Text>
        </Pressable>
        <Button title="Save changes" onPress={saveProfile} loading={busy} />
      </Sheet>
      <Sheet visible={sheet === 'password'} title="Change password" onClose={closeSheet}>
        <PasswordField label="Current password" value={pw1} onChangeText={setPw1} autoComplete="current-password" />
        <PasswordField label="New password" value={pw2} onChangeText={setPw2} strength autoComplete="new-password" />
        <Button title="Update password" onPress={changePassword} loading={busy} />
      </Sheet>
      <Sheet visible={sheet === 'delete'} title="Delete account" onClose={closeSheet}>
        <Text style={{ color: C.ink2, marginBottom: 12 }}>This permanently removes your profile and sign-in. Past orders stay with the store for its records, without your personal details. This cannot be undone.</Text>
        <PasswordField label="Enter your password to confirm" value={pw1} onChangeText={setPw1} />
        <Button title="Delete my account" variant="danger" onPress={deleteAccount} loading={busy} />
      </Sheet>
    </Page>
  );
}
