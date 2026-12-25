# Back to Start Compass — Android + Wear OS (Phase 0)

Native Kotlin app for phone and Galaxy Watch. The existing web app in the repository root stays
unchanged and is kept as the reference implementation. This folder is a separate Gradle
multi-module project.

Brand: **AIorSI** · Package: `com.aiorsi.backtostart`

## Modules

| Module | Type | Role |
|---|---|---|
| `:core:geo` | pure Kotlin/JVM | Port of `geo-core.js`, `compass-core.js` and `i18n.js`: haversine distance, bearing, heading delta, declination conversion, `resolveArrow`, `START_ACCURACY_GATE_M` (30 m), start-point validation, session/trail model, throttle, plain-text storage shape and EN/KO strings. JVM unit tests live here. |
| `:core:data` | Android library | Local DataStore (Preferences) storage for the start point, trail and GPS interval. No account, no server, no network call. |
| `:app` | Android app (phone) | Jetpack Compose UI. FusedLocationProvider `HIGH_ACCURACY` at 1/5/10 s inside a foreground location service (`foregroundServiceType="location"`, ongoing notification). Heading from `TYPE_ROTATION_VECTOR` with the `SENSOR_STATUS_ACCURACY_*` gate. `GeomagneticField` declination, shown on screen and applied to the arrow. Start save with the 30 m accuracy gate (confirmation dialog above the gate). Clear with a confirmation dialog. Safety notice. Sends the start point to the watch over the Wear Data Layer API. |
| `:wear` | Wear OS app | Wrist compass: arrow = start bearing − current heading, distance, accuracy ±m. Heading from `TYPE_ROTATION_VECTOR` with the same accuracy gate, `GeomagneticField` declination. Receives the start point from the phone over the Wear Data Layer API and asks the phone to resync with a button. If the direction sensor is unavailable or unreliable, the screen shows "센서 신뢰 불가" / "Direction sensor is not reliable" instead of faking a heading. |

## SDK and tool versions

Versions are pinned to stable releases verified on Google Maven, Maven Central and Gradle.

| Item | Version |
|---|---|
| Android Gradle Plugin | 8.7.3 |
| Gradle | 8.9 |
| Kotlin | 2.1.0 (with Compose compiler plugin 2.1.0) |
| Compose BOM | 2024.12.01 |
| compileSdk / targetSdk | 36 |
| minSdk | 26 (phone), 30 (wear) |
| Java | 17 |
| DataStore Preferences | 1.1.1 |
| Play Services Location | 21.3.0 |
| Play Services Wearable | 18.2.0 |
| AndroidX Wear | 1.4.0 |
| Activity Compose | 1.10.0 |
| Lifecycle | 2.8.7 |
| androidx.fragment | 1.2.1 (explicit in `:app`; `:wear` resolves 1.2.4 via `androidx.wear:wear`) |

All versions are declared in `gradle/libs.versions.toml`.

## Build and test

Open the `android/` folder in Android Studio (JDK 17, Android SDK Platform 36), or use the CLI:

```bash
cd android

# Pure JVM unit tests for the geo/heading/accuracy-gate core (no Android SDK needed)
# --configure-on-demand skips the Android modules, so CI needs no Android SDK.
./gradlew :core:geo:test --configure-on-demand

# Debug builds (needs Android SDK Platform 36)
./gradlew :app:assembleDebug
./gradlew :wear:assembleDebug
```

The Gradle wrapper is included (`gradlew`, `gradlew.bat`, `gradle-wrapper.jar`).

## Release build (R8 / minify)

Both `:app` and `:wear` release build types enable R8 code shrinking and resource shrinking
(`isMinifyEnabled = true`, `isShrinkResources = true`) with
`proguard-android-optimize.txt` plus the module's own `proguard-rules.pro`. This is required
for Play Console's "DEX code optimization" check (code minification ratio).

The app code has no reflection, serialization library (kotlinx.serialization, Gson, Moshi),
Parcelable or WebView JS bridge. The only name-based lookups are

- `CompassViewModel(Application)` created by the default ViewModel factory behind
  `by viewModels()`, and
- the manifest-declared components (`MainActivity`, `LocationTrackingService`,
  `PhoneWearListenerService`, `WearMainActivity`), which AGP keeps from the manifest and the
  rules files pin as a defensive copy.

See `app/proguard-rules.pro` and `wear/proguard-rules.pro` for the full audit.

`androidx.fragment` is declared explicitly in `:app` at 1.2.1. `play-services-basement` 18.4.0
(through Play Services Location / Wearable) pulls `androidx.fragment:fragment:1.1.0`, which Play
Console flags (recommended 1.2.1+). The `:wear` module already resolves 1.2.4 through
`androidx.wear:wear:1.4.0`, so it needs no override.

The phone app calls `enableEdgeToEdge()` and pads its scrollable content with
`WindowInsets.safeDrawing`, so on Android 15+ (edge-to-edge enforced for targetSdk 35+) the
content stays clear of the status and navigation bars.

Current version: `versionCode 3`, `versionName "0.1.2-native"` (both modules). Play Console
release-note drafts are in `android/RELEASE_NOTES.md`.

## What is NOT in CI

`.github/workflows/android.yml` runs only on changes under `android/` and contains:

- gitleaks secret scan
- `:core:geo:test` JVM unit tests

Release builds, signing keys, keystore files and AAB signing are **not** in CI and must not be
added there. Real-device testing, release signing and Play Store submission are done by the
repository owner on their own machine.

## Product rules kept here

- No sign-up, no login, no account.
- Local storage only: DataStore on the device. App logic makes zero network calls (Play Services
  Location is the only location provider; the Wear Data Layer talks only to the paired watch).
- No analytics SDK, no ad SDK, no ads.
- Start point accuracy gate: 30 m. Larger or missing accuracy needs an explicit confirmation.
- Start point and trail are deleted only after a confirmation dialog.
- North reference (true vs magnetic) and the declination value are shown on screen.
- No relative-alpha heading fallback. An unreliable sensor shows an explicit warning.
- Safety notice: the app is not a safety or navigation device.
- Brand shown: `AIorSI` only.

## Phase 0 scope and what remains

Phase 0 delivers the scaffold, the ported core with JVM tests, and a working phone + watch MVP.
Remaining work is tracked in the PR:

- Real-device verification on a phone and a Galaxy Watch (GPS, rotation vector accuracy
  behaviour, foreground service, Wear Data Layer sync).
- Muse UI design pass on the phone and watch screens.
- Release signing, versioning and Play Store submission.
- Optional next steps: mini-map on the phone, trail display on the watch, complication.
