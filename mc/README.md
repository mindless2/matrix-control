# Matrix Control (Capacitor -> Android APK)

UI from your Stitch designs (Cybertron design system), wired to the WLED JSON API.
Fonts, icons and CSS are bundled, so the app needs no internet (only your Wi-Fi to the lamp).

## Free, no installs: GitHub Actions
1. Create a free GitHub account and a new repository.
2. Upload everything in this folder, including the hidden .github folder
   (not node_modules, not android).
3. Open the Actions tab and wait for "Build APK" (about 5-8 min).
4. Download the "matrix-control-apk" artifact, unzip it, install app-debug.apk.

## Or build locally
Needs Node 18+, Android Studio, JDK 17:

    npm install
    npm run build:web
    npx cap add android
    npx cap sync android
    cd android && ./gradlew assembleDebug

APK: android/app/build/outputs/apk/debug/app-debug.apk

## Editing the design
Styles come from Tailwind (tailwind.config.js, src/app.css). After changing
www/index.html or www/app.js, run `npm run build:web` to rebuild www/app.css.
