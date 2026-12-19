import React from 'react';
import { View } from 'react-native';
import { Text } from './ScaledText';
import { AVATARS } from '../lib/avatars';
import { C } from '../lib/theme';

/** Round profile picture: the chosen avatar, or the person's first letter. */
export default function Avatar({ user, size = 56 }) {
  const a = null;   // initials only
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: a ? a.bg : C.brand, alignItems: 'center', justifyContent: 'center' }}>
      {a
        ? <Text style={{ fontSize: size * 0.54 }}>{a.emoji}</Text>
        : <Text style={{ color: '#fff', fontSize: size * 0.42, fontWeight: '900' }}>{user && user.name ? user.name.charAt(0).toUpperCase() : '?'}</Text>}
    </View>
  );
}
