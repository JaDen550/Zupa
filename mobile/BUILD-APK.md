# Building the real ZUPA Android app (APK)

Do this on your laptop, in the `mobile` folder (PowerShell). You only need a free account at https://expo.dev.

1. Open PowerShell and go to the app folder:
       cd C:\Users\josep\Downloads\zupa\zupa\mobile
2. Install the app's packages (once, and again after any update that adds packages):
       npm install
       npx expo install --fix
3. Install the build tool and sign in (use your Expo account; turn on two-factor in its settings):
       npm install -g eas-cli
       eas login
4. Link this folder to your Expo account (once). Answer Yes when it asks to create the project:
       eas init
5. Build the installable file:
       eas build -p android --profile preview
   - "Generate a new Android Keystore?"  ->  Yes.
   - The build runs on Expo's servers (about 15 to 30 minutes; the free plan can queue for longer).
   - When it finishes you get a link and a QR code. Open the link on your phone and download the .apk.
6. On the phone, open the downloaded file and allow "Install unknown apps" for your browser when asked. ZUPA appears as its own app with the ZUPA icon.

Later, for Google Play:  eas build -p android --profile production   (makes an .aab file for the Play Console).

Keep the signing key safe: run `eas credentials`, choose Android, and download a backup. If it is lost, the app cannot be updated on Google Play.

The app talks to https://zupa-dk45.onrender.com (set in eas.json). When the store gets its own domain, change that one line and build again.
