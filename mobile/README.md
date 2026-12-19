# ZUPA Mobile (Android + iOS)

One React Native (Expo) codebase for both stores. It talks to the same Express API as the website, so products, orders, payments, coupons and settings stay in sync everywhere.

**Customer app:** home, search/filter shop, product pages with reviews, cart, wishlist, checkout (mobile money), order tracking with payment retry, accounts, NLe/$ switch.
**Admin (sign in as an admin → Account → Admin portal):** dashboard, orders pipeline, payments (verify/reject, record manual payments), products CRUD, customers, coupons, store settings.

## 1. Run it on your Android phone with Expo Go

The app talks to the **live store** (`https://zupa-dk45.onrender.com`), so you do not need to run the server on your laptop.

1. Install **Expo Go** from the Play Store on your phone.
2. On your laptop, in PowerShell:

```powershell
cd C:\Users\josep\Downloads\zupa\zupa\mobile
npm install
npx expo install expo-web-browser expo-linear-gradient react-native-svg
npx expo install --fix
npx expo start
```

3. Scan the QR code with Expo Go (laptop and phone on the same Wi-Fi). If it cannot connect, stop it and run `npx expo start --tunnel` instead.
4. Press `r` in the terminal to reload after any change.

Sign in with your real ZUPA account. Everything (products, orders, coupons, the Christmas season, online payment) comes from the same server as the website.

**Online payment:** at checkout, "Pay online" opens the secure payment page in a browser tab. After you pay, close the tab to come back to the app; the order screen confirms the payment by itself (it also refreshes every 15 seconds).

## 2. Ship it to the stores

```bash
npm i -g eas-cli && eas login
eas build:configure
# set your real server URL in eas.json (preview/production → EXPO_PUBLIC_API_URL)
eas build -p android --profile preview      # installable .apk for testing
eas build -p all --profile production       # store builds (.aab + .ipa)
eas submit -p android      # Google Play
eas submit -p ios          # App Store
```

You will need a **Google Play developer account** (one-time $25) and an **Apple Developer account** ($99/year; iOS builds cannot be made without it). Change `sl.zupa.app` in `app.json` to your own bundle ID first.

## 3. Before real customers pay: required work

The app is feature-complete, but these parts of the backend are demo-grade and must change before launch:

1. **Host the server on HTTPS** (Render, Railway, a VPS behind Caddy/nginx). Stores and phones reject plain `http://` in production.
2. **Real payment gateway.** `/api/payments/:id/process` currently *simulates* approval, and the app sends the raw card number to your server. Replace it with a real provider's hosted/SDK flow (Monime is your intended provider: get its official API docs and credentials first, and never guess endpoints; cards via a hosted provider such as Stripe; Orange Money / Africell Money merchant APIs for mobile money) so card data never touches your server.
3. **Real database.** `data/db.json` is rewritten on every request and will corrupt or lose data under concurrent use. Move to PostgreSQL/SQLite/MongoDB.
4. **Auth hardening.** Tokens never expire and passwords have no rate limiting; add expiry, rate limits and password reset.
5. **Store requirements.** Apple and Google need a privacy policy URL, and Apple requires in-app account deletion; add a "Delete my account" endpoint and button.

## Project layout
```
mobile/
  app/            screens (file-based routing)
    (tabs)/       Home, Shop, Cart, Orders, Account
    admin/        admin portal
    product/[id]  order/[id]  checkout  login  register  wishlist
  components/     shared UI, product cards, payment sheets
  context/        app state: auth, cart, wishlist, currency, settings
  lib/            api client, theme, formatting, storage
```
