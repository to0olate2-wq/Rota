plugins { alias(libs.plugins.android.application) }

// The release key never lives in the repository. CI passes it in from secrets.
val keyFile: String? = System.getenv("KEYSTORE_FILE")?.takeIf { it.isNotBlank() }

android {
    namespace = "app.falak.rota"
    compileSdk = 36

    defaultConfig {
        applicationId = "app.falak.rota" // never change this: it would be a different app with no data
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (keyFile != null) create("release") {
            storeFile = file(keyFile)
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = System.getenv("KEY_ALIAS")
            keyPassword = System.getenv("KEY_PASSWORD")
        }
    }

    buildTypes {
        // The trial build installs beside the real app, so it can never touch its data.
        debug {
            applicationIdSuffix = ".trial"
            versionNameSuffix = "-trial"
            resValue("string", "app_name", "Rota trial")
        }
        release {
            isMinifyEnabled = false
            if (keyFile != null) signingConfig = signingConfigs.getByName("release")
            resValue("string", "app_name", "Rota")
        }
    }

    buildFeatures {
        buildConfig = true
        resValues = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // The screens and the scheduling engine are shared with the browser and iPhone versions.
    sourceSets.getByName("main").assets.srcDir("../web")
    lint { abortOnError = true }
}

dependencies {
    implementation(libs.androidx.core)
    androidTestImplementation(libs.test.runner)
    androidTestImplementation(libs.test.core)
    androidTestImplementation(libs.test.junit)
}
