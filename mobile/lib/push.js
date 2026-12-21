import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { api } from './api';
import { getJSON, setJSON } from './storage';

/** Expo Go cannot receive push notifications. Only the installed ZUPA app can. */
export const pushSupported = Constants.appOwnership !== 'expo' && Platform.OS === 'android';

if (pushSupported) {
  // show a banner even while the app is open
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false })
  });
}

/** Ask permission, get this phone's push token and give it to the server. Safe to call often; never throws. */
export async function registerPush() {
  if (!pushSupported || !Device.isDevice) return '';
  try {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'ZUPA', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 250, 250, 250], lightColor: '#ea580c'
    });
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return '';
    const projectId = (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.eas && Constants.expoConfig.extra.eas.projectId)
      || (Constants.easConfig && Constants.easConfig.projectId);
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api('/api/push/register', { method: 'POST', body: { token } });
    await setJSON('zupa_push', token);
    return token;
  } catch (e) { return ''; }   // e.g. Firebase not set up yet: the app simply carries on without push
}

/** Called at sign-out so the next person on this phone does not get this person's messages. */
export async function unregisterPush() {
  try {
    const token = await getJSON('zupa_push', '');
    if (token) await api('/api/push/unregister', { method: 'POST', body: { token } });
    await setJSON('zupa_push', '');
  } catch { /* ignore */ }
}
