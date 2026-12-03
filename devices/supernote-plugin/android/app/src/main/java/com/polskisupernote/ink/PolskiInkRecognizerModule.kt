package com.polskisupernote.ink

import android.content.Context
import android.content.pm.PackageManager
import android.os.SystemClock
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.google.mlkit.common.MlKitException
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognition
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModel
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognitionModelIdentifier
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizer
import com.google.mlkit.vision.digitalink.recognition.DigitalInkRecognizerOptions
import com.google.mlkit.vision.digitalink.recognition.Ink
import com.google.mlkit.vision.digitalink.recognition.RecognitionContext
import com.google.mlkit.vision.digitalink.recognition.WritingArea
import java.lang.reflect.Method
import java.lang.reflect.Modifier

/**
 * Google ML Kit Digital Ink Recognition, Polish model ("pl"), for the writing pad (JS: src/pad/recognize-device.js).
 * Same approach as the Boox shell (devices/boox-android InkRecognizer.kt): the model is downloaded once (~20 MB, from
 * Google's servers), then recognition runs on the device, offline.
 *
 *   status()                         -> {available, model: ready|absent|downloading|unknown|unavailable, init, why?,
 *                                        gms, apk, lang}
 *   download()                       -> {model: 'ready', ms}; rejects download_failed / unavailable / busy
 *   recognize(strokes, area, pre)    -> {candidates: [{text, score}], ms}; strokes = [{x: [], y: [], t: []}] in view
 *                                       points, area = {width, height} of the pad (or null), pre = text before it
 *
 * Inside the Supernote plugin host the plugin's APK (app.npk) is loaded with a DexClassLoader into the host's process:
 * its AndroidManifest is never installed. ML Kit normally starts itself from its manifest (MlKitInitProvider, and the
 * component registrars listed as meta-data of MlKitComponentDiscoveryService), so here it is started by hand:
 * the registrar class names are read from our own APK's manifest (getPackageArchiveInfo on the path of our class
 * loader), instantiated with our class loader and handed to MlKitContext. MlKitContext is internal API
 * (sdkinternal, @KeepForSdk), so it is reached by reflection: if its shape differs in this ML Kit version, status()
 * says so ("init") instead of crashing. In a normal app (manifest installed) ML Kit is already up and nothing is done.
 */
class PolskiInkRecognizerModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  private val lock = Any()
  private var initDone = false
  private var initError: String? = null
  private var initHow: String = "not started"
  private var model: DigitalInkRecognitionModel? = null
  private var recognizer: DigitalInkRecognizer? = null
  @Volatile private var downloading = false
  @Volatile private var modelReady = false

  /** Starts ML Kit once; returns null when it is usable, else why not. */
  private fun ensureInit(): String? {
    synchronized(lock) {
      if (initDone) return initError
      initDone = true
      initError =
          try {
            initMlKit()
            val id =
                DigitalInkRecognitionModelIdentifier.fromLanguageTag(LANG)
                    ?: throw IllegalStateException("ML Kit has no model for '$LANG'")
            model = DigitalInkRecognitionModel.builder(id).build()
            null
          } catch (t: Throwable) {
            Log.w(TAG, "ML Kit init failed", t)
            describe(t)
          }
      return initError
    }
  }

  private fun initMlKit() {
    val cls = Class.forName("com.google.mlkit.common.sdkinternal.MlKitContext")
    try {
      cls.getMethod("getInstance").invoke(null)
      initHow = "already running"
      return
    } catch (t: Throwable) {
      // not started yet: the usual case inside the plugin host
    }
    val app: Context = reactContext.applicationContext
    val names = registrarNames()
    val loader = javaClass.classLoader
    val registrars = ArrayList<Any>()
    val missing = ArrayList<String>()
    for (n in names) {
      try {
        registrars.add(Class.forName(n, true, loader).getDeclaredConstructor().newInstance())
      } catch (t: Throwable) {
        missing.add(n.substringAfterLast('.'))
      }
    }
    val withList: Method? =
        cls.methods.firstOrNull {
          Modifier.isStatic(it.modifiers) &&
              it.parameterTypes.size == 2 &&
              it.parameterTypes[0] == Context::class.java &&
              java.util.List::class.java.isAssignableFrom(it.parameterTypes[1])
        }
    if (withList != null && registrars.isNotEmpty()) {
      withList.invoke(null, app, registrars)
      initHow = "by hand: ${registrars.size} registrars via ${withList.name}" +
          (if (missing.isEmpty()) "" else ", not found: ${missing.joinToString()}")
    } else {
      cls.getMethod("initializeIfNeeded", Context::class.java).invoke(null, app)
      initHow = "initializeIfNeeded (manifest discovery" +
          (if (withList == null) ", no (Context, List) initializer" else ", no registrars found") + ")"
    }
    // throws if it still isn't up
    cls.getMethod("getInstance").invoke(null)
  }

  /** ML Kit's component registrars, as listed in our own APK's manifest; a fixed list if that can't be read. */
  private fun registrarNames(): List<String> {
    val out = LinkedHashSet<String>()
    val path = apkPath()
    if (path != null) {
      try {
        @Suppress("DEPRECATION")
        val info =
            reactContext.packageManager.getPackageArchiveInfo(
                path, PackageManager.GET_SERVICES or PackageManager.GET_META_DATA)
        val services = info?.services ?: emptyArray()
        val mlkit = services.filter { it.name.endsWith("MlKitComponentDiscoveryService") }
        for (si in mlkit.ifEmpty { services.toList() }) {
          val md = si.metaData ?: continue
          for (k in md.keySet()) if (k.startsWith(REGISTRAR_PREFIX)) out.add(k.removePrefix(REGISTRAR_PREFIX))
        }
      } catch (t: Throwable) {
        Log.w(TAG, "could not read the plugin manifest at $path", t)
      }
    }
    if (out.isEmpty()) out.addAll(FALLBACK_REGISTRARS)
    return out.toList()
  }

  /** The APK our classes were loaded from (the plugin host's DexClassLoader names it: zip file "…/app.npk"). */
  private fun apkPath(): String? {
    val text = javaClass.classLoader?.toString() ?: return null
    return Regex("(?:zip file|dex file) \"([^\"]+)\"").find(text)?.groupValues?.get(1)
        ?: reactContext.applicationInfo?.sourceDir
  }

  private fun hasPlayServices(): Boolean =
      try {
        @Suppress("DEPRECATION")
        reactContext.packageManager.getPackageInfo("com.google.android.gms", 0)
        true
      } catch (e: PackageManager.NameNotFoundException) {
        false
      } catch (t: Throwable) {
        false
      }

  private fun rec(m: DigitalInkRecognitionModel): DigitalInkRecognizer {
    synchronized(lock) {
      val r = recognizer ?: DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(m).build())
      recognizer = r
      return r
    }
  }

  @ReactMethod
  fun status(promise: Promise) {
    val out = Arguments.createMap()
    out.putString("lang", LANG)
    out.putBoolean("gms", hasPlayServices())
    out.putString("apk", apkPath())
    val err = ensureInit()
    out.putString("init", initHow)
    val m = model
    if (err != null || m == null) {
      out.putBoolean("available", false)
      out.putString("model", "unavailable")
      out.putString("why", err ?: "no model")
      promise.resolve(out)
      return
    }
    out.putBoolean("available", true)
    if (downloading) {
      out.putString("model", "downloading")
      promise.resolve(out)
      return
    }
    try {
      RemoteModelManager.getInstance()
          .isModelDownloaded(m)
          .addOnSuccessListener { have ->
            modelReady = have == true
            out.putString("model", if (modelReady) "ready" else "absent")
            promise.resolve(out)
          }
          .addOnFailureListener { e ->
            out.putString("model", "unknown")
            out.putString("why", describe(e))
            promise.resolve(out)
          }
    } catch (t: Throwable) {
      out.putString("model", "unknown")
      out.putString("why", describe(t))
      promise.resolve(out)
    }
  }

  /**
   * Downloads the pl model (once; then offline). No Wi-Fi condition is set: the Nomad has no other network, and the
   * condition check needs ACCESS_NETWORK_STATE, which the plugin host may not hold.
   */
  @ReactMethod
  fun download(promise: Promise) {
    val err = ensureInit()
    val m = model
    if (err != null || m == null) {
      promise.reject("unavailable", err ?: "no model")
      return
    }
    if (downloading) {
      promise.reject("busy", "a download is already running")
      return
    }
    downloading = true
    val t0 = SystemClock.elapsedRealtime()
    try {
      RemoteModelManager.getInstance()
          .download(m, DownloadConditions.Builder().build())
          .addOnSuccessListener {
            downloading = false
            modelReady = true
            val out = Arguments.createMap()
            out.putString("model", "ready")
            out.putDouble("ms", (SystemClock.elapsedRealtime() - t0).toDouble())
            promise.resolve(out)
          }
          .addOnFailureListener { e ->
            downloading = false
            promise.reject("download_failed", describe(e), e)
          }
    } catch (t: Throwable) {
      downloading = false
      promise.reject("download_failed", describe(t), t)
    }
  }

  @ReactMethod
  fun recognize(strokes: ReadableArray, area: ReadableMap?, preContext: String?, promise: Promise) {
    val err = ensureInit()
    val m = model
    if (err != null || m == null) {
      promise.reject("unavailable", err ?: "no model")
      return
    }
    val t0 = SystemClock.elapsedRealtime()
    val ink: Ink
    try {
      ink = buildInk(strokes)
    } catch (t: Throwable) {
      promise.reject("bad_strokes", describe(t), t)
      return
    }
    if (ink.strokes.isEmpty()) {
      promise.reject("empty", "no strokes")
      return
    }
    val context = RecognitionContext.builder().setPreContext((preContext ?: "").takeLast(20))
    if (area != null && area.hasKey("width") && area.hasKey("height")) {
      val w = area.getDouble("width").toFloat()
      val h = area.getDouble("height").toFloat()
      if (w > 0f && h > 0f) context.setWritingArea(WritingArea(w, h))
    }
    val go: () -> Unit = {
      try {
        rec(m)
            .recognize(ink, context.build())
            .addOnSuccessListener { result ->
              val list = Arguments.createArray()
              for (c in result.candidates) {
                val cm = Arguments.createMap()
                cm.putString("text", c.text)
                val score = c.score
                if (score != null) cm.putDouble("score", score.toDouble()) else cm.putNull("score")
                list.pushMap(cm)
              }
              val out = Arguments.createMap()
              out.putArray("candidates", list)
              out.putDouble("ms", (SystemClock.elapsedRealtime() - t0).toDouble())
              promise.resolve(out)
            }
            .addOnFailureListener { e -> promise.reject(codeOf(e), describe(e), e) }
      } catch (t: Throwable) {
        promise.reject(codeOf(t), describe(t), t)
      }
    }
    if (modelReady) {
      go()
      return
    }
    // not known to be on the device yet: say so plainly instead of ML Kit's generic failure
    try {
      RemoteModelManager.getInstance()
          .isModelDownloaded(m)
          .addOnSuccessListener { have ->
            if (have == true) {
              modelReady = true
              go()
            } else {
              promise.reject("model_absent", "the pl model is not downloaded yet (Diagnostyka › Test rozpoznawania)")
            }
          }
          .addOnFailureListener { e -> promise.reject("model_unknown", describe(e), e) }
    } catch (t: Throwable) {
      promise.reject("model_unknown", describe(t), t)
    }
  }

  private fun buildInk(strokes: ReadableArray): Ink {
    val b = Ink.builder()
    for (i in 0 until strokes.size()) {
      val s = strokes.getMap(i) ?: continue
      if (!s.hasKey("x") || !s.hasKey("y")) continue
      val xs = s.getArray("x") ?: continue
      val ys = s.getArray("y") ?: continue
      val ts = if (s.hasKey("t") && !s.isNull("t")) s.getArray("t") else null
      val n = minOf(xs.size(), ys.size())
      if (n == 0) continue
      val sb = Ink.Stroke.builder()
      for (j in 0 until n) {
        val x = xs.getDouble(j).toFloat()
        val y = ys.getDouble(j).toFloat()
        sb.addPoint(
            if (ts != null && j < ts.size()) Ink.Point.create(x, y, ts.getDouble(j).toLong())
            else Ink.Point.create(x, y))
      }
      b.addStroke(sb.build())
    }
    return b.build()
  }

  override fun invalidate() {
    synchronized(lock) {
      try {
        recognizer?.close()
      } catch (t: Throwable) {
        // already closed
      }
      recognizer = null
    }
    super.invalidate()
  }

  companion object {
    const val NAME = "PolskiInkRecognizer"
    private const val TAG = "PolskiInk"
    private const val LANG = "pl"
    private const val REGISTRAR_PREFIX = "com.google.firebase.components:"
    /** used only when our manifest can't be read; names not found are skipped (and named in status().init) */
    private val FALLBACK_REGISTRARS =
        listOf(
            "com.google.mlkit.common.internal.CommonComponentRegistrar",
            "com.google.mlkit.vision.common.internal.VisionCommonRegistrar",
            "com.google.mlkit.vision.digitalink.internal.DigitalInkRecognitionRegistrar")

    private fun codeOf(t: Throwable): String =
        if (t is MlKitException) "mlkit_${t.errorCode}" else t.javaClass.simpleName.ifEmpty { "error" }

    private fun describe(t: Throwable): String {
      var e: Throwable = t
      // reflection wraps the real error
      while (e is java.lang.reflect.InvocationTargetException && e.targetException != null) e = e.targetException
      val code = if (e is MlKitException) " (code ${e.errorCode})" else ""
      return "${e.javaClass.simpleName}: ${e.message ?: ""}$code".take(300)
    }
  }
}
