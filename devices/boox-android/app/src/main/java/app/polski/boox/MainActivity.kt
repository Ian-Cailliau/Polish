package app.polski.boox

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * A full-screen WebView running the Polski web app, plus the native writing pad
 * (`window.PolskiPen`, see [PenBridge] and README.md).
 *
 * The bundled copy is served from https://appassets.androidplatform.net/assets/web/ (a secure
 * origin, so localStorage, IndexedDB, the service worker and fetch() to the GitHub API for the
 * gist sync behave as in a browser). The live GitHub Pages site can be chosen instead.
 */
class MainActivity : ComponentActivity() {
    internal lateinit var pad: PadController
    private lateinit var web: WebView
    private lateinit var recognizer: InkRecognizer
    private var docStartShim = false
    private var fellBack = false

    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", IndexPathHandler(WebViewAssetLoader.AssetsPathHandler(this)))
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent?.getStringExtra(EXTRA_SOURCE)?.let { Prefs.setSource(this, it) }

        val root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        // Edge to edge and immersive; the keyboard (e.g. Onyx handwriting input) pushes the page up.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            v.setPadding(0, 0, 0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
            insets
        }
        immersive()

        recognizer = InkRecognizer { lang, state ->
            emit("status", JSONObject().put("lang", lang).put("model", state))
        }
        pad = PadController(this, root, recognizer, ::emit)
        setUpWebView()
        recognizer.ensure("pl") // the Polish model: downloaded once, offline afterwards

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    pad.isOpen -> pad.close("back")
                    web.canGoBack() -> web.goBack()
                    else -> moveTaskToBack(true) // keep the page (and an open round) alive
                }
            }
        })

        load()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra(EXTRA_SOURCE)?.let { setSource(it) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWebView() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG) // chrome://inspect over adb
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true // localStorage; IndexedDB is always on
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = true
            textZoom = 100
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }
        web.overScrollMode = View.OVER_SCROLL_NEVER // no glow animation on e-ink
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.setBackgroundColor(Color.WHITE)
        web.addJavascriptInterface(PenBridge(this), PenBridge.NATIVE_NAME)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, PenBridge.SHIM, setOf(ASSET_ORIGIN, originOf(BuildConfig.LIVE_URL)))
            docStartShim = true
        }

        // The service worker's own requests must also be served from the APK assets.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)
        ) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? =
                    assetLoader.shouldInterceptRequest(request.url)
            })
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (isOwnPage(request.url)) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (e: Exception) {
                    Log.w(TAG, "no app for ${request.url}")
                }
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                pad.close(null)
                if (!docStartShim) view.evaluateJavascript(PenBridge.SHIM, null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (!docStartShim) view.evaluateJavascript(PenBridge.SHIM, null)
            }

            // Live site unreachable and not cached by its service worker: use the bundled copy.
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && !fellBack && !isAssetPage(request.url)) {
                    fellBack = true
                    Log.w(TAG, "live site failed (${error.description}), loading the bundled copy")
                    view.loadUrl(BUNDLED_URL)
                }
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                Log.d("PolskiWeb", "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                return true
            }
        }
    }

    private fun load() {
        fellBack = false
        web.loadUrl(if (Prefs.source(this) == "live") BuildConfig.LIVE_URL else BUNDLED_URL)
    }

    /** "bundled" (the copy in the APK) or "live" (GitHub Pages); each origin has its own storage. */
    fun setSource(source: String) {
        Prefs.setSource(this, source)
        load()
    }

    fun infoJson(): JSONObject = JSONObject()
        .put("shell", "boox-android")
        .put("version", BuildConfig.VERSION_NAME)
        .put("onyx", Eink.isOnyx)
        .put("engine", pad.engine)
        .put("source", Prefs.source(this))
        .put("liveUrl", BuildConfig.LIVE_URL)
        .put("model", recognizer.state("pl"))

    /** Calls window.PolskiPen._emit(type, data) in the page (main thread). */
    fun emit(type: String, data: JSONObject) {
        if (!::web.isInitialized) return
        web.evaluateJavascript("window.PolskiPen&&window.PolskiPen._emit(${JSONObject.quote(type)},$data)", null)
    }

    private fun isAssetPage(url: Uri) = url.scheme == "https" && url.host == ASSET_HOST

    private fun isOwnPage(url: Uri) = isAssetPage(url) || url.toString().startsWith(BuildConfig.LIVE_URL)

    private fun immersive() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) immersive()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        pad.close("layout") // the box has moved; the page opens the pad again
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        pad.resume()
        immersive()
    }

    override fun onPause() {
        pad.pause()
        web.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        pad.close(null)
        recognizer.close()
        web.destroy()
        super.onDestroy()
    }

    /** Serves index.html for folder URLs (the service worker caches './'). */
    private class IndexPathHandler(private val inner: WebViewAssetLoader.PathHandler) : WebViewAssetLoader.PathHandler {
        override fun handle(path: String): WebResourceResponse? =
            inner.handle(if (path.isEmpty() || path.endsWith("/")) path + "index.html" else path)
    }

    companion object {
        private const val TAG = "Polski"
        const val EXTRA_SOURCE = "source"
        const val ASSET_HOST = "appassets.androidplatform.net" // WebViewAssetLoader.DEFAULT_DOMAIN
        const val ASSET_ORIGIN = "https://$ASSET_HOST"
        const val BUNDLED_URL = "$ASSET_ORIGIN/assets/web/index.html"

        fun originOf(url: String): String = Uri.parse(url).let { "${it.scheme}://${it.host}" }
    }
}

/** Small persistent settings of the shell. */
object Prefs {
    private fun sp(c: Context) = c.getSharedPreferences("polski-shell", Context.MODE_PRIVATE)

    fun source(c: Context): String = sp(c).getString("source", null) ?: BuildConfig.DEFAULT_SOURCE

    fun setSource(c: Context, s: String) {
        sp(c).edit().putString("source", if (s == "live") "live" else "bundled").apply()
    }
}
