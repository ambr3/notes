plugins {
    id("com.android.application")
}

// The PWA in the repo root is the only source of the web app. It is copied into
// the APK at build time, so android/ never holds its own copy.
val notesWebDir = rootProject.file("..")
val notesWebAssets = layout.buildDirectory.dir("generated/notesWeb")

@Suppress("UNCHECKED_CAST")
val notesManifest = groovy.json.JsonSlurper()
    .parse(File(notesWebDir, "manifest.webmanifest")) as Map<String, Any>
val notesVersion = notesManifest["version"] as String
val notesVersionCode = notesVersion.split(".")
    .map { it.toInt() }
    .let { (major, minor, patch) -> major * 10000 + minor * 100 + patch }

val copyNotesWeb by tasks.registering(Sync::class) {
    from(notesWebDir) {
        include(
            "index.html",
            "app.css",
            "seclusa-base.css",
            "manifest.webmanifest",
            "icon*.png",
            "icon*.svg",
            "src/**",
            "assets/**",
            "LICENSE",
            "LICENSE-GPL-3.0"
        )
    }
    into(notesWebAssets.map { it.dir("notes") })
}

android {
    namespace = "dev.seclusa.notes"
    compileSdk = 37
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "dev.seclusa.notes"
        minSdk = 29
        targetSdk = 36
        versionCode = notesVersionCode
        versionName = notesVersion
    }

    signingConfigs {
        getByName("debug") {
            storeFile = rootProject.file("keystore/debug.keystore")
            storePassword = "seclusa-debug-keystore"
            keyAlias = "seclusa"
            keyPassword = "seclusa-debug-keystore"
        }
        create("release") {
            storeFile = rootProject.file("keystore/release.keystore")
            storePassword = System.getenv("SECLUSA_KS_PASS") ?: ""
            keyAlias = System.getenv("SECLUSA_KEY_ALIAS") ?: "seclusa"
            keyPassword = System.getenv("SECLUSA_KEY_PASS") ?: (System.getenv("SECLUSA_KS_PASS") ?: "")
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("debug")
            isMinifyEnabled = false
        }
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = false
        }
    }

    sourceSets {
        getByName("main") {
            assets.directories.add(notesWebAssets.get().asFile.path)
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        checkReleaseBuilds = false
    }
}

tasks.named("preBuild") {
    dependsOn(copyNotesWeb)
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.8.1")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.18.0")

    // Build offline: pin transitive versions to the ones in the workspace Gradle cache.
    constraints {
        implementation("androidx.profileinstaller:profileinstaller:1.3.1")
        implementation("androidx.collection:collection:1.1.0")
    }
}

// Keep kotlin-stdlib aligned with AGP 9.3's built-in Kotlin 2.2.10 compiler so
// transitive 2.4.x stdlib bumps do not break metadata parsing.
configurations.configureEach {
    resolutionStrategy {
        force(
            "org.jetbrains.kotlin:kotlin-stdlib:2.2.10",
            "org.jetbrains.kotlin:kotlin-stdlib-jdk7:2.2.10",
            "org.jetbrains.kotlin:kotlin-stdlib-jdk8:2.2.10",
            "org.jetbrains.kotlin:kotlin-stdlib-common:2.2.10"
        )
    }
}
