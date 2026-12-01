import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Android document-start injection of the bridge shim.
 *
 * react-native-webview 14 injects `injectedJavaScriptBeforeContentLoaded` on Android with `evaluateJavascript` from
 * `onPageStarted`: that races the page's first script (and can run in the previous document), so in a share of page
 * loads the page starts without `window.Snap4IdHost`. iOS registers it as a `WKUserScript` at document start and has
 * no race. On Android the component's native module (`android/`, autolinked by Expo) registers the shim with AndroidX
 * WebKit `addDocumentStartJavaScript` on the WebView BEFORE the WebView is given its URL; `Snap4IdWebView` holds the
 * source back until `install` settles.
 *
 * `injectedJavaScriptBeforeContentLoaded` stays set as well (the shim is idempotent): it is the only path on iOS, and
 * the fallback where the module is absent (Expo Go, a non-Expo app) or the WebView lacks the feature — there the
 * page's bounded wait for the bridge (embed-protocol `waitForHost`) covers the race.
 */
export interface DocumentStartNative {
  /**
   * Register `script` at document start on the WebView inside the React view `viewTag`, for pages of `originRules`.
   * Resolves true when registered; false when not possible (feature unsupported, view not found).
   */
  install(viewTag: number, script: string, originRules: string[]): Promise<boolean>;
}

/** The native module on Android, when linked; null elsewhere (iOS needs none: WKUserScript). */
export function documentStartNative(): DocumentStartNative | null {
  if (Platform.OS !== 'android') return null;
  return requireOptionalNativeModule<DocumentStartNative>('Snap4IdDocumentStart');
}

/**
 * The document-start script: `script` in the main frame only (react-native-webview's
 * `injectedJavaScriptBeforeContentLoadedForMainFrameOnly` default, which iOS honours), never in a same-origin iframe.
 */
export function mainFrameOnly(script: string): string {
  return `if (window.top === window) {\n${script}\n}`;
}
