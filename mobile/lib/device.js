import AsyncStorage from '@react-native-async-storage/async-storage';

// A random id for this phone. The server uses it (with the phone number) to allow each coupon only once per customer and device.
let id = '';
export const deviceId = () => id;
export async function initDevice() {
  try {
    id = (await AsyncStorage.getItem('zupa_dev')) || '';
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      id = Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
      await AsyncStorage.setItem('zupa_dev', id);
    }
  } catch {
    if (!id) id = Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
  }
}
