pluginManagement {
    repositories {
        gradlePluginPortal()
        google()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // Onyx (Boox) SDK: onyxsdk-pen / -device / -base. Same repository and plain-http setting as
        // the Notable app and Onyx's own demo use; listed last so everything else comes from Google
        // and Maven Central.
        maven {
            url = uri("http://repo.boox.com/repository/maven-public/")
            isAllowInsecureProtocol = true
        }
    }
}

rootProject.name = "PolskiBoox"
include(":app")
