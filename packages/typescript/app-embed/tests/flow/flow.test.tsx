/**
 * `<Snap4IdFlow>`: rendered on a mocked WebView against a client on
 * in-memory ports; bridge round trips go through the mock's `onMessage` and `injectJavaScript`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler, Linking, Platform } from 'react-native';
import {
  createWebToHost,
  HostToWeb,
  PROTOCOL_VERSION,
  TrustMode,
  WebToHost,
  type HostToWebMessage,
  type WebToHostPayload,
  type WebToHostType,
} from '@snap4id-sdk/embed-protocol';
import { ComponentErrorCode, type Snap4IdClient } from '../../src/core';
import { HOST_SHIM, Snap4IdFlow, type FlowCloseReason, type Snap4IdFlowProps } from '../../src/flow';
import {
  artifactsFor,
  createTestClient,
  FAKE_PAGE_ORIGIN,
  purchaseRequestFor,
  TEST_JOB_ID,
  TEST_REF,
  TestHost,
} from '../../src/testing';

interface MockWebViewProps {
  testID: string;
  source: { uri: string };
  injectedJavaScriptBeforeContentLoaded: string;
  originWhitelist: string[];
  onShouldStartLoadWithRequest(request: { url: string; isTopFrame?: boolean }): boolean;
  onMessage(event: { nativeEvent: { data: string; url: string } }): void;
  onContentProcessDidTerminate(): void;
  onRenderProcessGone(): void;
  mediaCapturePermissionGrantType: string;
  allowFileAccess: boolean;
}

const mockWebViews: MockWebViewProps[] = [];
const mockInjected: string[] = [];

jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const WebView = React.forwardRef(function MockWebView(props: MockWebViewProps, ref) {
    React.useImperativeHandle(ref, () => ({ injectJavaScript: (script: string) => mockInjected.push(script) }));
    mockWebViews.push(props);
    return React.createElement(View, { testID: props.testID });
  });
  return { WebView };
});

afterEach(() => {
  mockWebViews.length = 0;
  mockInjected.length = 0;
  jest.restoreAllMocks();
});

const current = (): MockWebViewProps => {
  const props = mockWebViews[mockWebViews.length - 1];
  if (!props) throw new Error('no WebView rendered');
  return props;
};

/** Host → page messages, decoded from the injected `deliverScript`s. */
function delivered(): HostToWebMessage[] {
  return mockInjected.map((script) => {
    const match = /\((".*")\);\ntrue;$/s.exec(script);
    if (!match?.[1]) throw new Error(`unexpected script ${script}`);
    return JSON.parse(JSON.parse(match[1]) as string) as HostToWebMessage;
  });
}

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

async function fromPage<T extends WebToHostType>(type: T, payload: WebToHostPayload<T>, origin = FAKE_PAGE_ORIGIN) {
  await act(async () => {
    current().onMessage({
      nativeEvent: { data: JSON.stringify(createWebToHost(type, payload)), url: `${origin}/embed/test-verifier` },
    });
    await settle();
  });
}

const hello = (extra: Partial<WebToHostPayload<typeof WebToHost.hello>> = {}) =>
  fromPage(WebToHost.hello, { protocolVersion: PROTOCOL_VERSION, page: { partnerId: 'test-verifier' }, ...extra });

async function renderFlow(client: Snap4IdClient, props: Partial<Snap4IdFlowProps> = {}) {
  const closes: FlowCloseReason[] = [];
  const view = await render(<Snap4IdFlow client={client} onClose={({ reason }) => closes.push(reason)} {...props} />);
  await waitFor(() => expect(screen.queryByTestId('snap4id-flow-loading')).toBeNull());
  return { closes, view };
}

describe('<Snap4IdFlow> loading', () => {
  it('loads the launch URL with the shim injected before content, the exact origin only, camera props set', async () => {
    const host = new TestHost();
    await renderFlow(host.core);
    const webview = current();
    expect(webview.source.uri).toBe(`${FAKE_PAGE_ORIGIN}/embed/test-verifier`);
    expect(webview.injectedJavaScriptBeforeContentLoaded).toBe(HOST_SHIM);
    // Every request reaches our policy: react-native-webview would open a non-whitelisted one (sub-frames too) itself.
    expect(webview.originWhitelist).toEqual(['*']);
    expect(webview.onShouldStartLoadWithRequest({ url: `${FAKE_PAGE_ORIGIN}/embed/test-verifier/job/x` })).toBe(true);
    expect(webview.onShouldStartLoadWithRequest({ url: 'about:blank' })).toBe(true);
    expect(webview.onShouldStartLoadWithRequest({ url: 'http://127.0.0.1:80901/' })).toBe(false);
    expect(webview.mediaCapturePermissionGrantType).toBe('grantIfSameHostElsePrompt');
    expect(webview.allowFileAccess).toBe(false);
  });

  it('loads sub-frames (App Check reCAPTCHA) in place; a foreign top-frame https page opens in the system browser', async () => {
    const opened: string[] = [];
    jest.spyOn(Linking, 'openURL').mockImplementation(async (url: string) => {
      opened.push(url);
    });
    const host = new TestHost();
    await renderFlow(host.core);
    const webview = current();
    const recaptcha = 'https://www.google.com/recaptcha/api2/anchor?ar=1&k=key&co=x&hl=pl&v=v&size=invisible';
    expect(webview.onShouldStartLoadWithRequest({ url: recaptcha, isTopFrame: false })).toBe(true);
    expect(
      webview.onShouldStartLoadWithRequest({ url: 'https://www.gstatic.com/recaptcha/x', isTopFrame: false }),
    ).toBe(true);
    expect(webview.onShouldStartLoadWithRequest({ url: 'about:srcdoc', isTopFrame: false })).toBe(true);
    expect(webview.onShouldStartLoadWithRequest({ url: 'javascript:alert(1)', isTopFrame: false })).toBe(false);
    expect(webview.onShouldStartLoadWithRequest({ url: 'http://tracker.example/', isTopFrame: false })).toBe(false);
    expect(webview.onShouldStartLoadWithRequest({ url: `${FAKE_PAGE_ORIGIN}/x`, isTopFrame: true })).toBe(true);
    expect(opened).toEqual([]);
    // Top frame (Android reports every request as top frame): only the launch origin loads in place.
    expect(webview.onShouldStartLoadWithRequest({ url: recaptcha, isTopFrame: true })).toBe(false);
    expect(webview.onShouldStartLoadWithRequest({ url: 'https://evil.example/' })).toBe(false);
    expect(webview.onShouldStartLoadWithRequest({ url: 'intent://x#Intent;end', isTopFrame: true })).toBe(false);
    expect(opened).toEqual([recaptcha, 'https://evil.example/']);
  });

  it('resumes a job at its resume URL on the origin it was created on', async () => {
    const host = new TestHost();
    await host.page().send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await renderFlow(host.core, { jobId: TEST_JOB_ID });
    expect(current().source.uri).toBe(`${FAKE_PAGE_ORIGIN}/embed/test-verifier/job/${TEST_JOB_ID}`);
  });

  it('refuses an origin the build does not allow: origin_rejected, closed fatal, nothing loaded', async () => {
    const errors: { code: string }[] = [];
    const client = createTestClient({ dev: false, onError: (error) => errors.push(error) });
    const { closes } = await renderFlow(client);
    expect(mockWebViews).toEqual([]);
    expect(errors).toMatchObject([{ code: ComponentErrorCode.origin_rejected, fatal: true }]);
    expect(closes).toEqual(['fatal']);
  });
});

describe('<Snap4IdFlow> bridge', () => {
  it('answers the page hello through injectJavaScript, with the flow props', async () => {
    const host = new TestHost();
    await renderFlow(host.core, {
      doneScreen: 'photo',
      consent: { statistics: true },
      capabilities: { save: true },
      theme: { 'color.accent.primary': '#a855f7' },
      copy: { 'payment.order': { pl: 'Kup w Auto' } },
    });
    await hello();
    const [reply] = delivered();
    expect(reply?.type).toBe(HostToWeb.hello);
    expect(reply?.payload).toMatchObject({
      protocolVersion: PROTOCOL_VERSION,
      platform: 'test',
      doneScreen: 'photo',
      consent: { statistics: true },
      capabilities: { save: true, share: false },
      theme: { 'color.accent.primary': '#a855f7' },
      copy: { 'payment.order': { pl: 'Kup w Auto' } },
    });
  });

  it('ignores messages from another origin', async () => {
    const host = new TestHost();
    await renderFlow(host.core);
    await hello({}).then(() => undefined);
    mockInjected.length = 0;
    await fromPage(
      WebToHost.hello,
      { protocolVersion: PROTOCOL_VERSION, page: { partnerId: 'x' } },
      'https://evil.example',
    );
    expect(delivered()).toEqual([]);
  });

  it('sends consent.changed when the consent prop changes after the handshake', async () => {
    const host = new TestHost();
    const { view } = await renderFlow(host.core, { consent: { statistics: false } });
    await hello();
    await view.rerender(<Snap4IdFlow client={host.core} onClose={() => undefined} consent={{ statistics: true }} />);
    await waitFor(() => expect(delivered().map((m) => m.type)).toEqual([HostToWeb.hello, HostToWeb.consentChanged]));
    expect(delivered()[1]?.payload).toEqual({ consent: { statistics: true } });
  });

  it('calls onCompleted once for a completed job, however often the page reports it', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    await renderFlow(host.core);
    await hello();
    await fromPage(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    const completion = { jobId: TEST_JOB_ID, orderCode: 'O1', artifacts: artifactsFor(TEST_JOB_ID) };
    await fromPage(WebToHost.jobCompleted, completion);
    await fromPage(WebToHost.jobCompleted, completion);
    expect(host.completions).toEqual([completion]);
  });

  it('closes on the page close (page) and on a trust mode mismatch (fatal, reported)', async () => {
    const host = new TestHost();
    const first = await renderFlow(host.core);
    await fromPage(WebToHost.close, {});
    expect(first.closes).toEqual(['page']);
    await first.view.unmount();

    const second = await renderFlow(host.core);
    await hello({ trustMode: TrustMode.backend });
    expect(second.closes).toEqual(['fatal']);
    expect(host.errors).toMatchObject([{ code: 'trust_mode_mismatch', fatal: true }]);
  });
});

describe('<Snap4IdFlow> platform', () => {
  it('Android back: forwards back while the page can go back, else closes with reason back', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    let onBack: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      onBack = handler;
      return { remove: () => undefined };
    });
    const host = new TestHost();
    const { closes } = await renderFlow(host.core);
    await hello();
    await fromPage(WebToHost.canGoBack, { canGoBack: true });
    await act(async () => {
      expect(onBack?.({} as never)).toBe(true);
      await settle();
    });
    expect(delivered().map((m) => m.type)).toEqual([HostToWeb.hello, HostToWeb.back]);
    expect(closes).toEqual([]);
    await fromPage(WebToHost.canGoBack, { canGoBack: false });
    await act(async () => {
      onBack?.({} as never);
      await settle();
    });
    expect(closes).toEqual(['back']);
  });

  it('reloads the resume URL when the web content process is lost', async () => {
    const host = new TestHost();
    await renderFlow(host.core);
    await hello();
    await fromPage(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await act(async () => {
      current().onContentProcessDidTerminate();
      await settle();
    });
    expect(current().source.uri).toBe(`${FAKE_PAGE_ORIGIN}/embed/test-verifier/job/${TEST_JOB_ID}`);
    await act(async () => {
      current().onRenderProcessGone();
      await settle();
    });
    expect(current().source.uri).toBe(`${FAKE_PAGE_ORIGIN}/embed/test-verifier/job/${TEST_JOB_ID}`);
    expect(screen.getByTestId('snap4id-flow-webview')).toBeTruthy();
  });
});
