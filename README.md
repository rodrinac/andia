# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Android map tiles

The Map tab uses Google Maps on Android through `expo-maps`. Apple Maps (iOS) and Leaflet (web) do not use this key. `app.config.ts` reads `GOOGLE_MAPS_API_KEY` and, when it is non-empty, sets `android.config.googleMaps.apiKey`. Expo prebuild writes that value into `AndroidManifest.xml` as `com.google.android.geo.API_KEY`. The key is a build-time setting, so it stays out of the JavaScript bundle and out of git.

Leave the variable unset or blank when you do not have a key. Config evaluation still succeeds, and Android map tiles stay blank.

### Local development

```bash
cp .env.example .env
```

Put your key in `.env`. Expo CLI loads that file when you run `npx expo start`, `npx expo config`, or `npx expo prebuild`. `.env` is gitignored.

Tiles update only after a new Android native build (`npx expo run:android`, or an EAS build). Expo Go ships its own binary and its own Maps key, so a value in `.env` does not change tiles inside Expo Go.

### Continuous integration

`.github/workflows/e2e-android-maestro.yml` passes the `GOOGLE_MAPS_API_KEY` repository secret into the Maestro job. That job currently installs Expo Go, which does not embed this key. The variable is still provided so config evaluation, and any later prebuild step in that job, sees the same secret. Other workflows do not need it.

### EAS Build

Add the variables for each EAS environment. Keep `GOOGLE_MAPS_API_KEY` as a secret (no `EXPO_PUBLIC_` prefix) so the client bundle does not inline it. EAS injects it as `process.env.GOOGLE_MAPS_API_KEY` during prebuild:

```bash
eas env:create --name GOOGLE_MAPS_API_KEY --value <your-key> --environment development --visibility secret
eas env:create --name GOOGLE_MAPS_API_KEY --value <your-key> --environment preview --visibility secret
eas env:create --name GOOGLE_MAPS_API_KEY --value <your-key> --environment production --visibility secret
```

Set `EXPO_PUBLIC_ANDIA_API_URL` (plaintext) for remote preview and production builds to your deployed Cloudflare Worker API base URL ending in `/api`. The `eas-build-pre-install` guard validates it on remote preview/production builds:

```bash
eas env:set production --name EXPO_PUBLIC_ANDIA_API_URL --value https://andia.<subdomain>.workers.dev/api --visibility plaintext --scope project
npm run build:web:production
npx eas deploy --export-dir dist --environment production --prod
```

## Cloudflare Worker Integration

Andia includes an optional TypeScript Cloudflare Worker (`worker/`) that keeps the app 100% offline-first when unset:

- `GET /api/places/search` — edge-cached OpenStreetMap Nominatim place search & geocoding
- `POST /api/ai/place-tips` — Workers AI structured local tips (cached at the edge)
- `POST /api/ai/album-captions` — Workers AI album title, journal blurb, Instagram caption, hashtags, and slide captions
- `GET /health` — health check

See [docs/cloudflare-worker-runbook.md](docs/cloudflare-worker-runbook.md) for local dev, rate limiting, and deployment settings.

### Google Cloud

Before tiles load in a development or store build:

1. Enable **Maps SDK for Android** on the Google Cloud project that owns the key.
2. Restrict the key to Android apps.
3. Add this app's `android.package` plus the SHA-1 of the keystore that signs that build.

`app.json` does not set `android.package` yet. A prebuild without one fills in `com.anonymous.andia`. Choose a real package and add it before you restrict the key, then use that same package in Google Cloud. For a local debug build, the debug keystore fingerprint is:

```bash
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
```

Use the EAS or Play App Signing SHA-1 for those builds. A key restricted to the wrong package or certificate still produces blank tiles.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Media storage

Photos and videos picked on a place screen are persisted durably per platform:

- **iOS and Android:** files are copied under `<Documents>/media/<tripId>/<placePinId>/<mediaId>.<ext>`, and `MediaItem.uri` stores the **relative** path (`media/<tripId>/<placePinId>/<mediaId>.<ext>`). Paths are resolved against `Paths.document` at display, export, and delete time so media stays valid even if the iOS app container UUID changes across updates.
- **Web:** files are stored as `Blob` entries in IndexedDB (`andia_media` / `blobs`), and `MediaItem.uri` stores an `idb://media/<tripId>/<placePinId>/<mediaId>.<ext>` URI resolved to an object URL on demand and read directly during ZIP export.

Deleting a stop, a trip, or all data removes the corresponding stored files or IndexedDB entries.

## E2E testing

This project includes two E2E setups:

1. Playwright for Expo Web
2. Maestro for Android (Expo Go)

### Local: Playwright (web)

```bash
npm run test:e2e:web
```

Playwright starts Expo web server automatically from `playwright.config.ts`.

Onboarding layout screenshots (desktop 1440×900 and mobile 375×812) live next to `tests/e2e/web/onboarding.visual.spec.ts`. CI compares the page against those committed baselines. After an intentional layout change, review the diff and refresh the baselines:

```bash
npm run test:e2e:web -- --update-snapshots
```

Commit the updated PNG files with the layout change. The web workflow (`.github/workflows/e2e-web-playwright.yml`) runs the full Playwright suite, including these screenshots, and does not regenerate them.

### Local: Maestro (Android)

Prerequisites:

1. Android emulator running
2. Expo Go installed in emulator
3. App opened in Expo Go
4. Maestro installed (`curl -Ls "https://get.maestro.mobile.dev" | bash`)

Then run:

```bash
npm run test:e2e:android
npm run test:e2e:android:media
```

`.maestro/flows/media-persistence.yaml` attaches a photo to a stop, kills and relaunches Expo Go without clearing state, and verifies the photo stays attached (requires at least one image in the emulator gallery, which `scripts/test-e2e-android.sh` seeds automatically in CI).

### CI

1. Web E2E workflow: `.github/workflows/e2e-web-playwright.yml`
2. Android E2E workflow: `.github/workflows/e2e-android-maestro.yml`
