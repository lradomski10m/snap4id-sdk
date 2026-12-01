package dev.snap4id.appembed

import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Registers a script that the WebView runs at document start, in every page it loads, before any of the page's own
 * scripts (AndroidX WebKit `WebViewCompat.addDocumentStartJavaScript`, feature `DOCUMENT_START_SCRIPT`).
 *
 * react-native-webview 14 on Android injects `injectedJavaScriptBeforeContentLoaded` with `evaluateJavascript` from
 * `onPageStarted`, which races the page's first script (and can land in the previous document): the page then starts
 * without the host bridge. iOS is unaffected (a `WKUserScript` at document start). This module gives Android the same
 * guarantee. `install(viewTag, script, originRules)` finds the `android.webkit.WebView` inside the React view `viewTag`
 * (the flow's container, mounted before the WebView is given its URL) and registers `script` for `originRules`.
 * Resolves true when registered, false when the feature is unsupported, the view never appears or registration fails;
 * the JS side then loads the page anyway (the `injectedJavaScriptBeforeContentLoaded` shim + the page's bounded wait for the bridge remain).
 */
class Snap4IdDocumentStartModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("Snap4IdDocumentStart")

    AsyncFunction("install") { viewTag: Int, script: String, originRules: List<String>, promise: Promise ->
      if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
        promise.resolve(false)
        return@AsyncFunction
      }
      attempt(viewTag, script, originRules.toSet(), promise, MAX_ATTEMPTS)
    }.runOnQueue(Queues.MAIN)
  }

  /** The native view may be mounted a frame after JS asked: retry on the main thread for up to ~1 s. */
  private fun attempt(viewTag: Int, script: String, originRules: Set<String>, promise: Promise, left: Int) {
    val webView = findWebView(resolveView(viewTag))
    if (webView == null) {
      if (left <= 1) {
        promise.resolve(false)
      } else {
        mainHandler.postDelayed({ attempt(viewTag, script, originRules, promise, left - 1) }, RETRY_MS)
      }
      return
    }
    try {
      WebViewCompat.addDocumentStartJavaScript(webView, script, originRules)
      promise.resolve(true)
    } catch (error: Exception) {
      // An invalid origin rule (IllegalArgumentException) or a WebView without the feature.
      android.util.Log.w(TAG, "addDocumentStartJavaScript failed", error)
      promise.resolve(false)
    }
  }

  private fun resolveView(viewTag: Int): View? {
    val reactContext = appContext.reactContext as? ReactContext ?: return null
    return try {
      UIManagerHelper.getUIManagerForReactTag(reactContext, viewTag)?.resolveView(viewTag)
    } catch (error: Exception) {
      null // not mounted yet
    }
  }

  private fun findWebView(view: View?): WebView? {
    if (view == null) return null
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        findWebView(view.getChildAt(index))?.let { return it }
      }
    }
    return null
  }

  private companion object {
    const val TAG = "Snap4IdDocumentStart"
    const val MAX_ATTEMPTS = 60
    const val RETRY_MS = 16L
  }
}
