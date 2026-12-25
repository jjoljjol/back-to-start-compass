plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.aiorsi.backtostart.wear"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.aiorsi.backtostart.wear"
        minSdk = 30
        targetSdk = 36
        versionCode = 3
        versionName = "0.1.2-native"
    }

    buildTypes {
        release {
            // Same R8 hardening as the phone app. androidx.fragment resolves to 1.2.4 here
            // through androidx.wear:wear 1.4.0, which already satisfies the 1.2.1+ guideline.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(project(":core:geo"))
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.wear)
    implementation(libs.play.services.location)
    implementation(libs.play.services.wearable)
}
