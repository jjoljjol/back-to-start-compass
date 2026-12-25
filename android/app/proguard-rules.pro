# R8 / ProGuard rules for the phone app (:app) release build.
#
# The release build turns on isMinifyEnabled and isShrinkResources (see build.gradle.kts) to
# meet Play Console's "DEX code optimization" requirement. This file only keeps what the code
# actually needs; the audit below is what the rules are based on.
#
# Reflection / serialization audit (android/app/src/main/kotlin/com/aiorsi/backtostart):
#   - No WebView, no JavaScript interface, no @JavascriptInterface.
#   - No kotlinx.serialization, Gson, Moshi, Parcelable or Class.forName in app code.
#     Session persistence is plain text (serializeSession / parseSession in :core:geo) and
#     DataStore Preferences with fixed string/int keys.
#   - Compose UI is called directly (no ViewBinding, no @Preview at runtime).
#   - Sensors and location: HeadingSensor implements SensorEventListener and
#     LocationTrackingService passes an anonymous LocationCallback; both are plain objects
#     handed to the framework directly, not looked up by name.
#   - Wear Data Layer: WearSync / WearData use fixed DataMap keys and constants, no reflection.
#   - Play Services and AndroidX libraries ship their own consumer ProGuard rules.
#
# Things that ARE looked up by name at runtime:
#   1. CompassViewModel(Application) - created reflectively by the default ViewModel factory
#      behind `by viewModels()` in MainActivity.
#   2. Manifest-declared components (MainActivity, LocationTrackingService,
#      PhoneWearListenerService) - AGP generates keep rules from the manifest; pinned here too
#      so a manifest edit cannot silently drop them from the obfuscated build.

# 1. ViewModel constructor used by reflection.
-keepclassmembers class com.aiorsi.backtostart.CompassViewModel {
    <init>(android.app.Application);
}

# 2. Manifest-declared components (defensive copies of the AGP-generated rules).
-keep class com.aiorsi.backtostart.MainActivity { <init>(); }
-keep class com.aiorsi.backtostart.LocationTrackingService { <init>(); }
-keep class com.aiorsi.backtostart.PhoneWearListenerService { <init>(); }
