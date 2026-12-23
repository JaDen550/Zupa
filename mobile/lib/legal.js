import * as WebBrowser from 'expo-web-browser';
import { DEFAULT_API_URL } from './config';

/** Opens the privacy policy or terms in the phone's browser tab, then the customer taps back into the app. */
export async function openLegal(kind) {
  try { await WebBrowser.openBrowserAsync(DEFAULT_API_URL.replace(/\/+$/, '') + '/' + (kind === 'terms' ? 'terms' : 'privacy')); }
  catch { /* nothing to do */ }
}
