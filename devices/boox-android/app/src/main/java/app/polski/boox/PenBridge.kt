package app.polski.boox

import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * The native side of `window.PolskiPen`, added to the WebView as `__PolskiPenNative`. Pages call
 * the friendly wrapper in [SHIM] instead. Calls arrive on a WebView thread and are moved to the
 * main thread. Only the app's own pages are ever loaded (other links open in the browser).
 */
class PenBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun open(rect: String?, lang: String?, opts: String?) =
        ui { activity.pad.open(rect ?: "{}", lang ?: "pl", opts ?: "{}") }

    @JavascriptInterface
    fun clear() = ui { activity.pad.clear() }

    @JavascriptInterface
    fun close() = ui { activity.pad.close(null) }

    @JavascriptInterface
    fun done() = ui { activity.pad.recognize(final = true) }

    @JavascriptInterface
    fun setSource(source: String?) = ui { activity.setSource(source ?: "bundled") }

    @JavascriptInterface
    fun info(): String = activity.infoJson().toString()

    private fun ui(block: () -> Unit) {
        activity.runOnUiThread {
            try {
                block()
            } catch (t: Throwable) {
                Log.w("PolskiPen", "bridge call failed", t)
                activity.emit("status", JSONObject().put("error", t.message ?: t.javaClass.simpleName))
            }
        }
    }

    companion object {
        const val NATIVE_NAME = "__PolskiPenNative"

        /**
         * Defines window.PolskiPen for the page (at document start where the WebView supports it).
         * open() takes an element, a DOMRect or {x, y, w, h} in CSS pixels.
         */
        val SHIM = """
            (function () {
              var N = window.__PolskiPenNative;
              if (!N || (window.PolskiPen && window.PolskiPen._native)) return;
              function json(o) { return JSON.stringify(o || {}); }
              function rectOf(box) {
                var r = box && box.getBoundingClientRect ? box.getBoundingClientRect() : (box || {});
                return {
                  x: r.left != null ? r.left : r.x,
                  y: r.top != null ? r.top : r.y,
                  w: r.width != null ? r.width : r.w,
                  h: r.height != null ? r.height : r.h,
                  dpr: window.devicePixelRatio || 1
                };
              }
              window.PolskiPen = {
                _native: true,
                available: true,
                info: function () { try { return JSON.parse(N.info()); } catch (e) { return {}; } },
                open: function (box, lang, opts) { N.open(json(rectOf(box)), lang || 'pl', json(opts)); },
                clear: function () { N.clear(); },
                close: function () { N.close(); },
                done: function () { N.done(); },
                setSource: function (s) { N.setSource(String(s)); },
                _emit: function (type, data) {
                  var fn = type === 'result' ? window.onPenResult
                         : type === 'status' ? window.onPenStatus
                         : type === 'close' ? window.onPenClose : null;
                  try { if (typeof fn === 'function') fn(data); } catch (e) { console.error(e); }
                  try { window.dispatchEvent(new CustomEvent('polskipen:' + type, { detail: data })); } catch (e) {}
                }
              };
              try { window.dispatchEvent(new Event('polskipen:ready')); } catch (e) {}
            })();
        """.trimIndent()
    }
}
