/**
 * `<Snap4IdResume>`: hidden WebViews reopen queued jobs one at a time; each settles on its delivery,
 * its page closing, a load failure or the timeout, and then leaves `client.resumeQueue`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import {
  createWebToHost,
  WebToHost,
  type WebToHostType,
  type WebToHostPayload,
} from '@snap4id-sdk/embed-protocol';
import { ResumeEnd, Snap4IdResume } from '../../src/flow';
import { artifactsFor, FAKE_PAGE_ORIGIN, TEST_JOB_ID, TEST_JOB_ID_2, TestHost } from '../../src/testing';

interface MockWebViewProps {
  testID: string;
  source: { uri: string };
  onMessage(event: { nativeEvent: { data: string; url: string } }): void;
  onError(event: { nativeEvent: { description: string } }): void;
}

const mockMounted = new Map<string, MockWebViewProps>();

jest.mock('react-native-webview', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const WebView = React.forwardRef(function MockWebView(props: MockWebViewProps, _ref) {
    mockMounted.set(props.testID, props);
    return React.createElement(View, { testID: props.testID });
  });
  return { WebView };
});

afterEach(() => {
  mockMounted.clear();
});

function webviewOf(jobId: string) {
  return screen.queryByTestId(`snap4id-resume-webview-${jobId}`);
}

/** Sends a page message from the hidden WebView of `jobId`. */
async function fromPage<T extends WebToHostType>(jobId: string, type: T, payload: WebToHostPayload<T>) {
  const props = mockMounted.get(`snap4id-resume-webview-${jobId}`);
  if (!props) throw new Error(`no webview for ${jobId}`);
  await act(async () => {
    props.onMessage({
      nativeEvent: { data: JSON.stringify(createWebToHost(type, payload)), url: `${FAKE_PAGE_ORIGIN}/embed/x` },
    });
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('<Snap4IdResume>', () => {
  it('opens queued jobs one at a time at their resume URL and settles each on its delivery or close', async () => {
    const host = new TestHost(undefined, {}, {}, { onCompleted: () => undefined });
    const settled: [string, ResumeEnd][] = [];
    host.core.resumeQueue.add(TEST_JOB_ID, TEST_JOB_ID_2);
    render(<Snap4IdResume client={host.core} onSettled={(jobId, end) => settled.push([jobId, end])} />);
    await waitFor(() => expect(webviewOf(TEST_JOB_ID)).not.toBeNull());
    expect(webviewOf(TEST_JOB_ID_2)).toBeNull();
    expect(mockMounted.get(`snap4id-resume-webview-${TEST_JOB_ID}`)?.source.uri).toBe(
      `${FAKE_PAGE_ORIGIN}/embed/test-verifier/job/${TEST_JOB_ID}?auto=1`,
    );

    await fromPage(TEST_JOB_ID, WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'O1',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    expect(settled).toEqual([[TEST_JOB_ID, ResumeEnd.delivered]]);
    expect(host.completions.map((c) => c.jobId)).toEqual([TEST_JOB_ID]);
    await waitFor(() => expect(webviewOf(TEST_JOB_ID_2)).not.toBeNull());
    expect(webviewOf(TEST_JOB_ID)).toBeNull();

    await fromPage(TEST_JOB_ID_2, WebToHost.close, {});
    expect(settled[1]).toEqual([TEST_JOB_ID_2, ResumeEnd.closed]);
    expect(host.core.resumeQueue.current).toEqual([]);
    expect(screen.toJSON()).toBeNull();
  });

  it('moves on after a load failure, and after the timeout', async () => {
    const host = new TestHost();
    const settled: [string, ResumeEnd][] = [];
    render(
      <Snap4IdResume
        client={host.core}
        jobIds={[TEST_JOB_ID, TEST_JOB_ID_2]}
        timeoutMs={1000}
        onSettled={(jobId, end) => settled.push([jobId, end])}
      />,
    );
    await waitFor(() => expect(webviewOf(TEST_JOB_ID)).not.toBeNull());
    await act(async () => {
      mockMounted.get(`snap4id-resume-webview-${TEST_JOB_ID}`)?.onError({ nativeEvent: { description: 'offline' } });
    });
    expect(settled).toEqual([[TEST_JOB_ID, ResumeEnd.loadFailed]]);
    await waitFor(() => expect(webviewOf(TEST_JOB_ID_2)).not.toBeNull());
    await waitFor(() => expect(settled[1]).toEqual([TEST_JOB_ID_2, ResumeEnd.timedOut]), { timeout: 3000 });
    // Prop mode: the jobs were never queued on the client.
    expect(host.core.resumeQueue.current).toEqual([]);
    expect(screen.toJSON()).toBeNull();
  });
});
