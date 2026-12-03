package com.polskisupernote.pad

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * The pen pad: registers [InkPadViewManager] (`PolskiInkPad`, src/pad/InkPad.js). No native module.
 * Registered by one line in MainApplication.kt, which buildPlugin.sh reads into PluginConfig's reactPackages
 * (the Supernote host instantiates the packages listed there from app.npk; it never runs MainApplication).
 */
class InkPadPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = emptyList()

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = listOf(InkPadViewManager())
}
