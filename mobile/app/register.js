import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable } from 'react-native';
import { Text } from '../components/ScaledText';
import { useRouter } from 'expo-router';
import { useApp } from '../context/AppContext';
import { C } from '../lib/theme';
import { Button, Field, Page, PasswordField, passwordIssue } from '../components/ui';
import { openLegal } from '../lib/legal';

export default function Register() {
  const router = useRouter();
  const { register, verifyEmail, resendCode, toast } = useApp();
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(null);   // set once the code has been emailed
  const [code, setCode] = useState('');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const submit = async () => {
    setErr('');
    if (f.name.trim().length < 2) return setErr('Enter your full name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return setErr('Enter a valid email address.');
    if (f.phone.trim() && !/^\+?[0-9 ]{8,15}$/.test(f.phone.trim())) return setErr('Enter a valid phone number, e.g. +232 77 123456.');
    const issue = passwordIssue(f.password); if (issue) return setErr(issue);
    if (f.password !== f.confirm) return setErr('The two passwords do not match.');
    setBusy(true);
    try {
      const u = await register({ name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), password: f.password });
      if (u.verify) { setPending(u.email); return; }
      toast(`Welcome, ${u.name.split(' ')[0]}!`);
      router.canGoBack() ? router.back() : router.replace('/');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setErr('');
    if (code.replace(/\D/g, '').length !== 6) return setErr('Enter the 6-digit code from the email.');
    setBusy(true);
    try {
      const u = await verifyEmail(pending, code.replace(/\D/g, ''));
      toast(`Welcome, ${u.name.split(' ')[0]}!`);
      router.canGoBack() ? router.back() : router.replace('/');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const resend = async () => { setErr(''); try { await resendCode(pending); toast('A new code is on its way.'); } catch (e) { setErr(e.message); } };

  if (pending) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Page contentStyle={{ padding: 20 }}>
          <Text style={{ fontSize: 26, fontWeight: '900', color: C.ink, marginBottom: 4 }}>Check your email</Text>
          <Text style={{ color: C.muted, marginBottom: 22 }}>We sent a 6-digit code to {pending}.</Text>
          <Field label="Verification code" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" onSubmitEditing={confirm} />
          {err ? <Text style={{ color: C.red, marginBottom: 12, fontWeight: '600' }}>{err}</Text> : null}
          <Button title="Verify and create account" onPress={confirm} loading={busy} />
          <Pressable onPress={resend} style={{ marginTop: 18, alignItems: 'center' }}><Text style={{ color: C.brand, fontWeight: '800' }}>Send a new code</Text></Pressable>
          <Pressable onPress={() => { setPending(null); setCode(''); setErr(''); }} style={{ marginTop: 12, alignItems: 'center' }}><Text style={{ color: C.ink2 }}>Change email</Text></Pressable>
        </Page>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Page contentStyle={{ padding: 20 }}>
        <Text style={{ fontSize: 26, fontWeight: '900', color: C.ink, marginBottom: 4 }}>Create your account</Text>
        <Text style={{ color: C.muted, marginBottom: 22 }}>It takes less than a minute.</Text>
        <Field label="Full name" value={f.name} onChangeText={set('name')} autoCapitalize="words" autoComplete="name" />
        <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoComplete="email" />
        <Field label="Phone (optional)" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="+232 7X XXX XXX" />
        <PasswordField label="Password" value={f.password} onChangeText={set('password')} strength autoComplete="new-password" />
        <PasswordField label="Confirm password" value={f.confirm} onChangeText={set('confirm')} autoComplete="new-password" onSubmitEditing={submit} />
        {err ? <Text style={{ color: C.red, marginBottom: 12, fontWeight: '600' }}>{err}</Text> : null}
        <Button title="Create account" onPress={submit} loading={busy} />
        <Text style={{ color: C.muted, fontSize: 12, textAlign: 'center', marginTop: 12 }}>
          By creating an account you agree to our <Text style={{ color: C.brand, fontWeight: '700' }} onPress={() => openLegal('terms')}>Terms of service</Text> and <Text style={{ color: C.brand, fontWeight: '700' }} onPress={() => openLegal('privacy')}>Privacy policy</Text>.
        </Text>
        <Pressable onPress={() => router.replace('/login')} style={{ marginTop: 18, alignItems: 'center' }}>
          <Text style={{ color: C.ink2 }}>Already have an account? <Text style={{ color: C.brand, fontWeight: '800' }}>Sign in</Text></Text>
        </Pressable>
      </Page>
    </KeyboardAvoidingView>
  );
}
