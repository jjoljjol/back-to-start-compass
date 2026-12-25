plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.aiorsi.backtostart"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.aiorsi.backtostart"
        minSdk = 26
        targetSdk = 36
        versionCode = 3
        versionName = "0.1.2-native"
    }

    buildTypes {
        release {
            // R8 code shrinking + obfuscation. Play Console requires the DEX code
            // optimization (minification) ratio to meet its threshold.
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
    implementation(project(":core:data"))
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.core.ktx)
    // Explicitly raise androidx.fragment: play-services-basement 18.4.0 pulls fragment 1.1.0,
    // which Play Console flags (recommended 1.2.1+). Gradle picks the highest requested version.
    implementation(libs.androidx.fragment)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.play.services.location)
    implementation(libs.play.services.wearable)
}
