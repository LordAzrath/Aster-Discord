plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 1.2.18: Android settings controls and responsive layout
android {
    namespace = "com.aster.floating"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.aster.floating"
        minSdk = 26
        targetSdk = 35
        versionCode = 49
        versionName = "1.2.18"
    }

    signingConfigs {
        create("release") {
            storeFile = file(System.getenv("ASTER_KEYSTORE_PATH") ?: "missing-release-key.jks")
            storePassword = System.getenv("ASTER_KEYSTORE_PASSWORD")
            keyAlias = "aster-companion"
            keyPassword = System.getenv("ASTER_KEY_PASSWORD")
        }
    }

    buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
}
