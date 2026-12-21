# Push notifications for the ZUPA app

Push messages reach the phone even when the app is closed. They only work in the installed app (not Expo Go).
You do this setup once. It uses Google's free Firebase service and Expo's free push service.

## 1. Create the Firebase project (about 10 minutes, free)
1. Go to https://console.firebase.google.com and sign in with a Google account you control. Turn on two-factor sign-in for it.
2. Click **Create a project**, name it `ZUPA`, and turn **off** Google Analytics (you don't need it).
3. On the project page click the **Android icon** (Add app).
   - Android package name: `sl.zupa.app`   (exactly like this)
   - App nickname: ZUPA. Skip the SHA-1 box. Click **Register app**.
4. Click **Download google-services.json**. Put that file in the `mobile` folder (next to `app.json`). Then just click Next / Continue to finish.

## 2. Give Expo permission to send through Firebase
1. In Firebase: the gear icon, **Project settings**, then the **Service accounts** tab.
2. Click **Generate new private key**, then **Generate key**. A `.json` file downloads. This file is a secret:
   keep it OUT of the project folder and never paste it anywhere (not in chat, not on GitHub).
3. In PowerShell, in the `mobile` folder:
       npx eas-cli@latest credentials
   Choose **Android**, then a build profile (preview), then **Google Service Account**,
   then **Manage your Google Service Account Key for Push Notifications (FCM V1)**,
   then **Set up a Google Service Account Key for Push Notifications**, and give it the path of the downloaded `.json` file.
4. Afterwards you can delete that downloaded key file from your computer, or keep it in a private password-protected place.

## 3. Install the new packages and build
       npx expo install expo-notifications expo-device
       npx eas-cli@latest build -p android --profile preview
(answer **n** to the emulator question), then install the new APK on your phone.

## 4. Try it
- Open the app and sign in. Android asks "Allow ZUPA to send notifications?" Tap **Allow**.
- Website admin: **Admin, Notify**. The page should say it will reach 1 phone. Write a title and message, pick a product, send.
- Close the app first. The notification should appear on the phone with the product picture.
- Tapping it opens that product in the app.

## What customers and the owner get
- Customers: order updates (payment received, delivered, an item removed, refunds), price drops on things they bought or viewed, and the campaign messages you send from Admin, Notify.
- Admins signed in to the app: "New order", "Payment received", "Payment to verify".
- Customers can switch off deal messages in Me, Edit profile.
