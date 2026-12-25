# R8 / ProGuard rules for the Wear OS app (:wear) release build.
#
# The release build turns on isMinifyEnabled and isShrinkResources (see build.gradle.kts) to
# meet Play Console's "DEX code optimization" requirement.
#
# Reflection / serialization audit (android/wear/src/main/kotlin/com/aiorsi/backtostart/wear):
#   - No ViewModel, no WebView, no JavaScript interface.
#   - No kotlinx.serialization, Gson, Moshi, Parcelable or Class.forName in wear code.
#   - DataClient.OnDataChangedListener, SensorEventListener and LocationCallback are anonymous
#     objects handed to the APIs directly.
#   - WearData reads the Data Layer DataMap by fixed string keys ("hasStart", "lat", "lon", ...);
#     no class-name reflection.
#   - androidx.wear, Compose and Play Services ship their own consumer ProGuard rules.
#
# Things that ARE looked up by name at runtime:
#   - WearMainActivity is declared in AndroidManifest.xml and instantiated by the framework.
#     AGP generates a keep rule from the manifest; pinned here too as a defensive copy.

-keep class com.aiorsi.backtostart.wear.WearMainActivity { <init>(); }
