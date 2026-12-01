/**
 * Transport between the page and the host, independent of the host's stack.
 *
 * - The host injects `hostShimSource()` before the page's scripts run. It defines `window.Snap4IdHost` with
 *   `postMessage(json)` (page → host) and `ready()`.
 * - The page defines `window.Snap4IdBridge.receive(json)` and calls `Snap4IdHost.ready()` once it can receive.
 *   The shim can arrive a moment after the page's first script (react-native-webview on Android without document-start
 *   injection): a page waits for it, bounded (`waitForHost` in `page-client.ts`), before concluding "no host".
 * - The host delivers host → page messages by evaluating `deliverScript(json)`; messages that arrive before the page
 *   is ready are queued by the shim.
 *
 * Only the expression that posts to the host differs per stack: React Native WebView (the default), iOS
 * `webkit.messageHandlers.<name>.postMessage(json)`, Android `<interface>.postMessage(json)`.
 */
export const REACT_NATIVE_POST = 'window.ReactNativeWebView.postMessage(json)';

export const SHIM_GLOBAL = 'Snap4IdHost';
export const PAGE_GLOBAL = 'Snap4IdBridge';
const DELIVER_GLOBAL = '__snap4idHostDeliver';

export function hostShimSource(postExpression: string = REACT_NATIVE_POST): string {
  return `(function () {
  if (window.${SHIM_GLOBAL}) return;
  var queue = [];
  var isReady = false;
  function deliver(json) {
    var bridge = window.${PAGE_GLOBAL};
    if (bridge && typeof bridge.receive === 'function') bridge.receive(json);
    else queue.push(json);
  }
  window.${SHIM_GLOBAL} = {
    postMessage: function (json) { ${postExpression}; },
    ready: function () {
      isReady = true;
      var pending = queue;
      queue = [];
      pending.forEach(deliver);
    }
  };
  window.${DELIVER_GLOBAL} = function (json) {
    if (!isReady) { queue.push(json); return; }
    deliver(json);
  };
})();
true;`;
}

/** Script the host evaluates in the page to deliver one host → page message (already serialised JSON). */
export function deliverScript(json: string): string {
  return `window.${DELIVER_GLOBAL} && window.${DELIVER_GLOBAL}(${JSON.stringify(json)});\ntrue;`;
}
