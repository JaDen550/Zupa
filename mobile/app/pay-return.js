import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Loading } from '../components/ui';

/** The payment page sends the customer back here (zupa://pay-return). Show them their order. */
export default function PayReturn() {
  const router = useRouter();
  const { order } = useLocalSearchParams();
  useEffect(() => {
    const id = Array.isArray(order) ? order[0] : order;
    if (id) router.replace('/order/' + id); else router.replace('/orders');
  }, [order]);
  return <View style={{ flex: 1 }}><Loading /></View>;
}
