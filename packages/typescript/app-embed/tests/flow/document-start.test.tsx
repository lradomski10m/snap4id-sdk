/**
 * Android document-start injection of the bridge shim: `Snap4IdWebView` registers the shim on its WebView
 * through the native module BEFORE giving the WebView its URL, so the page can never start without the bridge
 * (react-native-webview 14's `onPageStarted` + `evaluateJavascript` injection races the page's first script).
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { createRef } from 'react';
import type { HostSession } from '../../src/core/session';
import type { DocumentStartNative } from '../../src/flow/document-start';
import { mainFrameOnly } from '../../src/flow/document-start';
import { HOST_SHIM, HOST_SHIM_DOCUMENT_START, Snap4IdWebView, type WebViewHandle } from '../../src/flow/webview';
import { FAKE_PAGE_ORIGIN } from '../../src/testing';

interface MockWebViewProps {
  source?: { uri: string };
  injectedJavaScriptBeforeContentLoaded: string;
}

const mockWebViews: MockWebViewProps[] = [];

jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const WebView = React.forwardRef(function MockWebView(props: MockWebViewProps & { testID: string }, _ref) {
    mockWebViews.push(props);
    return React.createElement(View, { testID: props.testID });
  });
  return { WebView };
});

jest.mock('react-native/Libraries/ReactNative/RendererProxy', () => ({
  ...jest.requireActual<object>('react-native/Libraries/ReactNative/RendererProxy'),
  findNodeHandle: () => 42,
}));

afterEach(() => {
  mockWebViews.length = 0;
});

const LAUNCH = { url: `${FAKE_PAGE_ORIGIN}/embed/test-verifier`, allowedOrigin: FAKE_PAGE_ORIGIN };
const session = { receive: jest.fn() } as unknown as HostSession;
const latest = (): MockWebViewProps => {
  const props = mockWebViews[mockWebViews.length - 1];
  if (!props) throw new Error('no WebView rendered');
  return props;
};

/** A fake native module whose `install` the test settles. */
function fakeNative() {
  const calls: { tag: number; script: string; origins: string[] }[] = [];
  let settle: (registered: boolean) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const native: DocumentStartNative = {
    install: (tag, script, origins) => {
      calls.push({ tag, script, origins });
      return new Promise<boolean>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
    },
  };
  return { native, calls, settle: (ok: boolean) => settle(ok), fail: (error: Error) => fail(error) };
}

const renderView = (documentStart: DocumentStartNative | null) =>
  render(
    <Snap4IdWebView
      launch={LAUNCH}
      session={session}
      webviewRef={createRef<WebViewHandle>()}
      documentStart={documentStart}
    />,
  );

describe('Snap4IdWebView document-start shim', () => {
  it('registers the main-frame shim for the launch origin before the WebView gets its URL', async () => {
    const fake = fakeNative();
    await renderView(fake.native);
    expect(latest().source).toBeUndefined();
    expect(fake.calls).toEqual([{ tag: 42, script: HOST_SHIM_DOCUMENT_START, origins: [FAKE_PAGE_ORIGIN] }]);
    await act(async () => fake.settle(true));
    expect(latest().source).toEqual({ uri: LAUNCH.url });
    // The injectedJavaScriptBeforeContentLoaded shim stays (idempotent): iOS path and fallback.
    expect(latest().injectedJavaScriptBeforeContentLoaded).toBe(HOST_SHIM);
  });

  it('still loads the page when registration is not possible (unsupported WebView, view not found, error)', async () => {
    const unsupported = fakeNative();
    await renderView(unsupported.native);
    await act(async () => unsupported.settle(false));
    expect(latest().source).toEqual({ uri: LAUNCH.url });

    mockWebViews.length = 0;
    const failing = fakeNative();
    await renderView(failing.native);
    expect(latest().source).toBeUndefined();
    await act(async () => failing.fail(new Error('boom')));
    expect(latest().source).toEqual({ uri: LAUNCH.url });
  });

  it('loads immediately without the module (iOS: WKUserScript at document start)', async () => {
    await renderView(null);
    expect(latest().source).toEqual({ uri: LAUNCH.url });
  });

  it('wraps the shim for the main frame only', () => {
    expect(HOST_SHIM_DOCUMENT_START).toBe(mainFrameOnly(HOST_SHIM));
    const run = (isTop: boolean) => {
      const win: Record<string, unknown> = { ReactNativeWebView: { postMessage: () => undefined } };
      win.top = isTop ? win : {};
      new Function('window', HOST_SHIM_DOCUMENT_START)(win);
      return win.Snap4IdHost !== undefined;
    };
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
  });
});
