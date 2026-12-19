// The live ZUPA server. Change it only while developing: Account → Server address (shown in development builds),
// or start with EXPO_PUBLIC_API_URL=http://192.168.0.10:3000 npx expo start
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://zupa-dk45.onrender.com').replace(/\/+$/, '');
