package com.polskisupernote.ink

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Part B of the pad: the ML Kit recogniser (PolskiInkRecognizerModule). The plugin host loads only the packages named
 * in PluginConfig.json "reactPackages", which buildPlugin.sh fills from the add(…) lines in MainApplication.kt: this
 * package is registered there by its full name.
 */
class PolskiInkRecognizerPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      listOf(PolskiInkRecognizerModule(reactContext))

  override fun createViewManagers(
      reactContext: ReactApplicationContext
  ): List<ViewManager<in Nothing, in Nothing>> = emptyList()
}
