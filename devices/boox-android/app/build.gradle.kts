import javax.inject.Inject

plugins {
    id("com.android.application")
}

// The web app is the shared core: the APK carries a copy of the built GitHub Pages files
// (`python3 src/build.py` writes them into the repository root), so nothing is forked here.
val webDir: File = rootProject.file(providers.gradleProperty("polskiWebDir").getOrElse("../.."))
val liveUrl: String = providers.gradleProperty("polskiLiveUrl").getOrElse("https://ian-cailliau.github.io/Polish/")
val defaultSource: String = providers.gradleProperty("polskiSource").getOrElse("bundled")

android {
    namespace = "app.polski.boox"
    compileSdk {
        version = release(36)
    }

    defaultConfig {
        applicationId = "app.polski.boox"
        minSdk = 29 // Android 10+: covers the Go 10.3 (Android 12) and the Go 10.3 Gen II (Android 15)
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "LIVE_URL", "\"$liveUrl\"")
        buildConfigField("String", "DEFAULT_SOURCE", "\"$defaultSource\"")
    }

    // Optional fixed signing key (CI secret), so a new APK installs over the old one and the
    // WebView's storage (progress, sync token) survives updates. Without it the per-machine
    // debug key is used.
    signingConfigs {
        getByName("debug") {
            fun env(name: String, default: String) = System.getenv(name)?.takeIf { it.isNotBlank() } ?: default
            val ks = env("POLSKI_KEYSTORE", "")
            if (ks.isNotEmpty() && file(ks).exists()) {
                storeFile = file(ks)
                storePassword = env("POLSKI_KEYSTORE_PASSWORD", "android")
                keyAlias = env("POLSKI_KEY_ALIAS", "androiddebugkey")
                keyPassword = env("POLSKI_KEY_PASSWORD", env("POLSKI_KEYSTORE_PASSWORD", "android"))
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
        jniLibs {
            // The Onyx artifacts ship overlapping native libraries (as in Notable).
            pickFirsts += "**/*.so"
        }
    }
}

/** Copies the built web app into the APK assets under `web/`. */
abstract class CopyWebApp : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val topFiles: ConfigurableFileCollection

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val dataFiles: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val fs: FileSystemOperations

    @TaskAction
    fun copy() {
        if (topFiles.files.none { it.name == "index.html" && it.isFile }) {
            throw GradleException("No built web app (index.html) found. Run `python3 src/build.py` in the repository root first.")
        }
        fs.sync {
            from(topFiles)
            from(dataFiles) { into("data") }
            into(outputDir.dir("web"))
        }
    }
}

val copyWebApp = tasks.register<CopyWebApp>("copyWebApp") {
    topFiles.from(
        listOf("index.html", "sw.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png")
            .map { File(webDir, it) }
    )
    dataFiles.from(File(webDir, "data"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(copyWebApp, CopyWebApp::outputDir)
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity:1.10.1")
    implementation("androidx.webkit:webkit:1.14.0")

    // Handwriting recognition, on-device; the Polish model ("pl", ~20 MB) is downloaded once.
    implementation("com.google.mlkit:digital-ink-recognition:19.0.0")

    // Onyx Pen SDK: the versions and exclusions of Notable (github.com/Ethran/notable).
    implementation("com.onyx.android.sdk:onyxsdk-device:1.3.7") {
        exclude(group = "com.android.support", module = "support-compat")
    }
    implementation("com.onyx.android.sdk:onyxsdk-pen:1.5.9") {
        exclude(group = "com.android.support", module = "support-compat")
        exclude(group = "com.android.support", module = "appcompat-v7")
        exclude(group = "com.onyx.android.sdk", module = "onyxsdk-geometry")
        exclude(group = "com.tencent", module = "mmkv")
    }
    implementation("com.onyx.android.sdk:onyxsdk-base:1.8.10") {
        exclude(group = "com.android.support", module = "support-compat")
        exclude(group = "com.android.support", module = "appcompat-v7")
        exclude(group = "com.tencent", module = "mmkv")
    }
    // The Onyx SDK calls hidden Android APIs and runs on RxJava 2.
    implementation("org.lsposed.hiddenapibypass:hiddenapibypass:4.3")
    implementation("io.reactivex.rxjava2:rxjava:2.2.21")
    implementation("io.reactivex.rxjava2:rxandroid:2.1.1")
}
