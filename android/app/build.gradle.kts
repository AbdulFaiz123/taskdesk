plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

/** A Gradle property or "" (Firebase values: optional, docs/android.md). */
fun prop(name: String): String = (findProperty(name) as String?)?.trim().orEmpty()

/** The upload key (Google Play) from the environment; without it the release build stays unsigned (forks, CI). */
fun env(name: String): String = System.getenv(name)?.trim().orEmpty()
val uploadKeystore = env("TASKDESK_UPLOAD_KEYSTORE")

android {
    namespace = "dev.taskdesk.mobile"
    compileSdk = 36

    defaultConfig {
        // Forks: your own id here (and in your Firebase project).
        applicationId = prop("taskdesk.applicationId").ifEmpty { "dev.taskdesk.mobile" }
        minSdk = 28
        targetSdk = 36  // Google Play: new apps and updates need 36 since 31.08.2026
        versionCode = prop("taskdesk.versionCode").ifEmpty { "1" }.toInt()
        versionName = prop("taskdesk.versionName").ifEmpty { "0.1.0" }
        buildConfigField("String", "FCM_APP_ID", "\"${prop("taskdesk.fcm.appId")}\"")
        buildConfigField("String", "FCM_API_KEY", "\"${prop("taskdesk.fcm.apiKey")}\"")
        buildConfigField("String", "FCM_PROJECT_ID", "\"${prop("taskdesk.fcm.projectId")}\"")
        buildConfigField("String", "FCM_SENDER_ID", "\"${prop("taskdesk.fcm.senderId")}\"")
    }

    signingConfigs {
        if (uploadKeystore.isNotEmpty()) {
            create("release") {
                storeFile = file(uploadKeystore)
                storePassword = env("TASKDESK_UPLOAD_KEYSTORE_PASSWORD")
                keyAlias = env("TASKDESK_UPLOAD_KEY_ALIAS").ifEmpty { "upload" }
                keyPassword = env("TASKDESK_UPLOAD_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            if (uploadKeystore.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    // The shared list rule's cases (web/view.cases.json) for ViewRuleTest.
    sourceSets["test"].resources.srcDir("../../web")
    testOptions.unitTests.isReturnDefaultValues = true
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.androidx.lifecycle.process)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    implementation(libs.compose.material.icons)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.firebase.messaging)
    debugImplementation(libs.compose.ui.tooling)
    testImplementation(libs.junit)
}
