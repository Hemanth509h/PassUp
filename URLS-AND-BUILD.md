# URLs and Android builds: GigFinance and PassUp

## URLs

| | GigFinance | PassUp |
|---|---|---|
| Backend (Cloudflare Worker) | https://gigfinance-api.hemanth509.workers.dev | https://passup-backend-worker.hemanth509.workers.dev |
| Health check | https://gigfinance-api.hemanth509.workers.dev/health | https://passup-backend-worker.hemanth509.workers.dev/api-status |
| Code | https://github.com/Hemanth509h/GigFinance-app | https://github.com/Hemanth509h/PassUp |
| Releases | https://github.com/Hemanth509h/GigFinance-app/releases | https://github.com/Hemanth509h/PassUp/releases |
| Newest APK | https://github.com/Hemanth509h/GigFinance-app/releases/latest/download/gigfinance.apk | https://github.com/Hemanth509h/PassUp/releases/latest/download/passup.apk |

The apps use these backends by default. To use another one, set
`EXPO_PUBLIC_API_URL` (see `.env.example` in the app folder) and build again.

## Needed once

- Node.js 22 or newer and Java 21
- Android SDK, with its folder in `ANDROID_HOME`:

  ```bash
  export ANDROID_HOME="$HOME/Android/Sdk"
  ```

- GitHub CLI, signed in as the owner of the repositories (only for releases):

  ```bash
  gh auth login
  ```

## Build an APK on this computer

Run these in the folder that holds both projects.

```bash
./GigFinance-app/release-apk.sh --build-only   # GigFinance-app/dist/gigfinance.apk
./PassUp/release-apk.sh --build-only           # PassUp/dist/passup.apk
```

The first build is slow; later ones are faster. The same by hand:

```bash
# GigFinance
cd GigFinance-app/app
npm ci
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a

# PassUp
cd PassUp/passup
npx pnpm@10.34.10 install --frozen-lockfile
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
```

The APK is then in `android/app/build/outputs/apk/release/app-release.apk`.

## Signing keys

- **GigFinance** uses Expo's default key.
- **PassUp** is signed by `release-apk.sh` with a private key in
  `~/.android-keys`: `passup.jks` and `passup.password`. Back up both files
  and never commit them. Without them, installed apps cannot be updated.

A PassUp APK built by hand or with `expo run:android` has the default key, so
it cannot be installed over a released one. Uninstall the other one first.

## Install on a phone

Turn on USB debugging, connect the phone, then:

```bash
adb install -r GigFinance-app/dist/gigfinance.apk
adb install -r PassUp/dist/passup.apk
```

## Run while developing

```bash
cd GigFinance-app/app && npx expo run:android
cd PassUp/passup && npx expo run:android
```

## Publish an APK in a GitHub release

1. Raise `version` and `android.versionCode` in `app.json`
   (`GigFinance-app/app/app.json` or `PassUp/passup/app.json`).
2. Commit and push.
3. Run the script. It builds the APK and adds it to release `v<version>`:

   ```bash
   ./GigFinance-app/release-apk.sh
   ./PassUp/release-apk.sh
   ```

## Deploy a backend

```bash
cd GigFinance-app/backend   # or PassUp/backend
npm ci
npx wrangler deploy
```

Its secrets are stored in Cloudflare, never in the repository. To change one:

```bash
npx wrangler secret put MONGODB_URI
npx wrangler secret put JWT_SECRET
```
