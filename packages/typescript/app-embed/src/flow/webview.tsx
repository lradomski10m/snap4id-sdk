import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { findNodeHandle, Linking, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { hostShimSource } from '@snap4id-sdk/embed-protocol';
import { originOf } from '../core/origin';
import type { Launch } from '../core/launch';
import type { HostSession } from '../core/session';
import { documentStartNative, mainFrameOnly, type DocumentStartNative } from './document-start';
import { WEBVIEW_MEDIA_PROPS } from './permissions';

/** react-native-webview types its props with `P = undefined`, which makes them `never`: pin `object`. */
export type WebViewHandle = WebView<object>;

/** The embed-protocol host shim, injected before the page's scripts run. */
export const HOST_SHIM = hostShimSource();

/** The shim as an Android document-start script (main frame only): `document-start.ts`. */
export const HOST_SHIM_DOCUMENT_START = mainFrameOnly(HOST_SHIM);

/** Whether the WebView may navigate to `url`: only the launch origin (exactly), or the blank page. */
export function mayNavigate(url: string, allowedOrigin: string): boolean {
  return url === 'about:blank' || originOf(url) === allowedOrigin;
}

/** What the WebView does with a load request: load it in place, drop it, or drop it and hand it to the system browser. */
export type LoadDecision = 'allow' | 'block' | 'external';

/** The request fields the decision reads (`isTopFrame`: iOS reports it per frame; Android always reports `true`). */
export interface LoadRequest {
  url: string;
  isTopFrame?: boolean;
}

/**
 * Applies to every load the WebView asks about. The top frame may only show the launch origin (or the blank page); any
 * other `https` page it is sent to (a link, `target=_blank` with no new windows) opens in the system browser, anything
 * else is dropped. A sub-frame (iOS asks for each one: reCAPTCHA for App Check, `www.google.com/recaptcha/…`) loads in
 * place when it is `https` or `about:` — it neither navigates the page away nor can talk to the host (only the launch
 * origin's messages are accepted: `HostSession`); other schemes are dropped, never opened outside. A request without
 * `isTopFrame` counts as top frame.
 */
export function loadDecision(request: LoadRequest, allowedOrigin: string): LoadDecision {
  const { url } = request;
  if (request.isTopFrame === false) return /^(https:|about:)/i.test(url) ? 'allow' : 'block';
  if (mayNavigate(url, allowedOrigin)) return 'allow';
  return /^https:\/\//i.test(url) ? 'external' : 'block';
}

export interface Snap4IdWebViewProps {
  launch: Pick<Launch, 'url' | 'allowedOrigin'>;
  /** The URL to load; default `launch.url` (the flow switches to the resume URL after a process loss). */
  uri?: string;
  session: HostSession;
  webviewRef: RefObject<WebViewHandle | null>;
  testID?: string;
  /** Remote debugging of the page (debug builds only). */
  debuggable?: boolean;
  onLoadError?: (message: string) => void;
  /** The web content process was terminated (iOS) or the renderer is gone (Android): reload the page. */
  onProcessGone?: () => void;
  /** Android document-start injection; default the component's native module (null: none, e.g. iOS). Tests: a fake. */
  documentStart?: DocumentStartNative | null;
}

/**
 * The embedded Snap4ID page: the bridge shim is injected before the page's scripts run (Android: registered at
 * document start first, the URL is loaded only after that settled — `document-start.ts`), only the launch origin may be
 * navigated to (and only its messages are accepted: `HostSession`), camera capture / file chooser per
 * `WEBVIEW_MEDIA_PROPS`, no new windows.
 */
export function Snap4IdWebView({
  launch,
  uri,
  session,
  webviewRef,
  testID = 'snap4id-webview',
  debuggable = false,
  onLoadError,
  onProcessGone,
  documentStart,
}: Snap4IdWebViewProps) {
  const [native] = useState(() => (documentStart !== undefined ? documentStart : documentStartNative()));
  // Android with the module: no source until the shim is registered on this WebView (same mount, before any load).
  const [shimReady, setShimReady] = useState(native === null);
  const containerRef = useRef<ComponentRef<typeof View>>(null);
  const allowedOrigin = launch.allowedOrigin;
  useEffect(() => {
    if (native === null) return;
    let cancelled = false;
    const tag = containerRef.current ? (findNodeHandle(containerRef.current) ?? null) : null;
    const installed =
      tag === null ? Promise.resolve(false) : native.install(tag, HOST_SHIM_DOCUMENT_START, [allowedOrigin]);
    // Whatever the outcome the page loads: without document start the `injectedJavaScriptBeforeContentLoaded` shim + the page's wait remain.
    void installed
      .catch(() => false)
      .then(() => {
        if (!cancelled) setShimReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [native, allowedOrigin]);

  const onMessage = (event: WebViewMessageEvent) => {
    void session.receive(event.nativeEvent.data, event.nativeEvent.url);
  };
  return (
    <View ref={containerRef} collapsable={false} style={styles.webview}>
      <WebView<object>
        ref={webviewRef}
        testID={testID}
        style={styles.webview}
        {...(shimReady ? { source: { uri: uri ?? launch.url } } : {})}
        // react-native-webview checks `originWhitelist` BEFORE our callback and hands every non-matching URL to
        // `Linking.openURL` — sub-frames included (iOS asks per frame), so a reCAPTCHA iframe opened Safari. Every request
        // therefore reaches `loadDecision`, which applies the exact origin policy to the top frame only.
        originWhitelist={ALL_REQUESTS}
        onShouldStartLoadWithRequest={(request) => {
          const decision = loadDecision(request, launch.allowedOrigin);
          if (decision === 'external') void Linking.openURL(request.url).catch(() => undefined);
          return decision === 'allow';
        }}
        injectedJavaScriptBeforeContentLoaded={HOST_SHIM}
        onMessage={onMessage}
        onError={(event) => onLoadError?.(event.nativeEvent.description)}
        onHttpError={(event) => onLoadError?.(`HTTP ${event.nativeEvent.statusCode}`)}
        onContentProcessDidTerminate={() => onProcessGone?.()}
        onRenderProcessGone={() => onProcessGone?.()}
        javaScriptEnabled
        domStorageEnabled
        {...WEBVIEW_MEDIA_PROPS}
        setSupportMultipleWindows={false}
        webviewDebuggingEnabled={debuggable}
      />
    </View>
  );
}

const ALL_REQUESTS = ['*'];

const styles = StyleSheet.create({
  webview: { flex: 1, backgroundColor: 'transparent' },
});
