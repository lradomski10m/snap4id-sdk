import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import type { Snap4IdClient } from '@snap4id-sdk/app-embed';
import { ClientProvider } from '../src/client-context';
import { errors } from '../src/errors';

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children?: ReactNode }) => children ?? null;
  Stack.Screen = () => null;
  return { Stack, useRouter: () => mockRouter, useLocalSearchParams: () => mockParams };
});
let mockSettings: unknown;
jest.mock('../src/settings', () => ({ loadSettings: () => mockSettings }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));

let mockFlowProps: Record<string, unknown> = {};
const mockResume = jest.fn((_props: unknown) => null);
const mockStart = jest.fn(async () => ({}));
jest.mock('@snap4id-sdk/app-embed', () => {
  const { View } = jest.requireActual('react-native');
  return {
    ...jest.requireActual('@snap4id-sdk/app-embed'),
    Snap4IdFlow: (props: Record<string, unknown>) => {
      mockFlowProps = props;
      return <View testID={String(props.testID)} />;
    },
    Snap4IdResume: (props: unknown) => mockResume(props),
    createSnap4IdClient: jest.fn(() => ({ start: mockStart })),
  };
});

import HomeScreen from '../src/app/index';
import FlowScreen from '../src/app/flow';
import PhotoScreen from '../src/app/photo/[jobId]';
import RootLayout from '../src/app/_layout';

const mockSave = jest.fn(async (_jobId: string, _code: string) => undefined);
const mockShare = jest.fn(async (_jobId: string, _code: string) => undefined);
const mockDelete = jest.fn(async (_jobId: string) => undefined);
const mockClear = jest.fn(async () => undefined);
const flush = () => act(async () => {});

function fakeClient(photos: { jobId: string; orderCode: string }[] = []): Snap4IdClient {
  const subscribe = () => () => undefined;
  return {
    jobs: {
      list: async () => photos.map((p) => ({ ...p, updatedAt: '2026-01-01T00:00:00Z' })),
      subscribe,
    },
    downloads: {
      list: async () =>
        photos.map((p) => ({
          jobId: p.jobId,
          code: 'main',
          title: 'Main',
          mimeType: 'image/jpeg',
          filename: 'main.jpg',
          localUri: `file:///${p.jobId}/main.jpg`,
          bytes: 1,
        })),
      subscribe,
    },
    files: { save: mockSave, share: mockShare },
    deleteJob: mockDelete,
    clearAllData: mockClear,
  } as unknown as Snap4IdClient;
}

const withClient = (client: Snap4IdClient, ui: ReactNode) => <ClientProvider value={client}>{ui}</ClientProvider>;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  errors.dismiss();
});

describe('HomeScreen', () => {
  it('shows the empty state', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    expect(screen.getByTestId('photos-empty')).toBeTruthy();
    expect(screen.getByTestId('get-photo')).toBeTruthy();
  });

  it('lists photos and opens one', async () => {
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <HomeScreen />));
    await flush();
    expect(screen.queryByTestId('photos-empty')).toBeNull();
    expect(screen.getByTestId('tile-image-main').props.source).toEqual({ uri: 'file:///eu-1/main.jpg' });
    fireEvent.press(screen.getByTestId('photo-row-eu-1'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/photo/[jobId]', params: { jobId: 'eu-1' } });
  });

  it('clears all photos only after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <HomeScreen />));
    await flush();
    await fireEvent.press(screen.getByTestId('clear-all'));
    expect(mockClear).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await buttons.find((b) => b.text === 'Delete')?.onPress?.();
    await flush();
    expect(mockClear).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  it('deletes one photo from its swipe action, only after confirming', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <HomeScreen />));
    await flush();
    await fireEvent.press(screen.getByTestId('delete-photo-swipe-eu-1'));
    expect(mockDelete).not.toHaveBeenCalled();
    await (alert.mock.calls[0]?.[2] ?? []).find((b) => b.text === 'Delete')?.onPress?.();
    await flush();
    await flush();
    expect(mockDelete).toHaveBeenCalledWith('eu-1');
    alert.mockRestore();
  });

  it('has no "Clear all" when there are no photos', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    expect(screen.queryByTestId('clear-all')).toBeNull();
  });

  it('opens the flow from "Get your photo"', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    fireEvent.press(screen.getByTestId('get-photo'));
    expect(mockRouter.push).toHaveBeenCalledWith('/flow');
  });

  it('shows reported errors in a banner', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    await act(async () => errors.report({ code: 'duplicate_purchase', fatal: false }));
    expect(screen.getByTestId('error-banner')).toBeTruthy();
    expect(screen.getByText(/charged twice/)).toBeTruthy();
  });
});

describe('error banner lifecycle (regression A: a check failure must not stay on screen)', () => {
  it('a page-handled error (processing_failed) never reaches the banner', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    await act(async () =>
      errors.report({ code: 'processing_failed', fatal: false, message: 'checks failed', jobId: 'eu-1' }),
    );
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('an error is cleared when a later job is delivered and when a new flow opens', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    await act(async () => errors.report({ code: 'save_failed', fatal: false, message: 'Disk full', jobId: 'eu-1' }));
    expect(screen.getByTestId('error-banner')).toBeTruthy();
    await act(async () => errors.jobDelivered('eu-2'));
    expect(screen.queryByTestId('error-banner')).toBeNull();
    await act(async () => errors.report({ code: 'save_failed', fatal: false, message: 'Disk full', jobId: 'eu-2' }));
    await act(async () => errors.flowOpened());
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('a refund notice (duplicate_purchase) stays until dismissed', async () => {
    await render(withClient(fakeClient(), <HomeScreen />));
    await flush();
    await act(async () => errors.report({ code: 'duplicate_purchase', fatal: false, jobId: 'eu-1' }));
    await act(async () => errors.jobDelivered('eu-1'));
    await act(async () => errors.flowOpened());
    expect(screen.getByText(/charged twice/)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId('error-banner')));
    expect(screen.queryByTestId('error-banner')).toBeNull();
  });

  it('opening the flow clears an earlier banner', async () => {
    await act(async () => errors.report({ code: 'save_failed', fatal: false, message: 'Disk full', jobId: 'eu-1' }));
    await render(withClient(fakeClient(), <FlowScreen />));
    await flush();
    expect(errors.current()).toBeNull();
  });
});

describe('FlowScreen', () => {
  it('renders the flow (a new job) and goes back on close', async () => {
    await render(withClient(fakeClient(), <FlowScreen />));
    expect(screen.getByTestId('snap4id-flow')).toBeTruthy();
    expect(mockFlowProps.jobId).toBeUndefined();
    (mockFlowProps.onClose as () => void)();
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('resumes a job when given a jobId, and goes home on close without history', async () => {
    mockParams = { jobId: 'eu-9' };
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await render(withClient(fakeClient(), <FlowScreen />));
    expect(mockFlowProps.jobId).toBe('eu-9');
    (mockFlowProps.onClose as () => void)();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('PhotoScreen deletion', () => {
  it('deletes the photo after confirming and goes back; cancelling deletes nothing', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockParams = { jobId: 'eu-1' };
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <PhotoScreen />));
    await waitFor(() => expect(screen.getByTestId('delete-photo')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('delete-photo'));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    await buttons.find((b) => b.text === 'Cancel')?.onPress?.();
    await flush();
    expect(mockDelete).not.toHaveBeenCalled();
    await buttons.find((b) => b.text === 'Delete')?.onPress?.();
    await flush();
    expect(mockDelete).toHaveBeenCalledWith('eu-1');
    expect(mockRouter.back).toHaveBeenCalled();
    alert.mockRestore();
  });

  it('keeps the screen and reports when the deletion fails', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockDelete.mockRejectedValueOnce(new Error('disk full'));
    mockParams = { jobId: 'eu-1' };
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <PhotoScreen />));
    await waitFor(() => expect(screen.getByTestId('delete-photo')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('delete-photo'));
    await (alert.mock.calls[0]?.[2] ?? []).find((b) => b.text === 'Delete')?.onPress?.();
    await flush();
    await flush();
    expect(alert).toHaveBeenLastCalledWith('Could not delete', 'disk full');
    expect(mockRouter.back).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe('PhotoScreen', () => {
  it('shows the image and the order code, and saves and shares the file', async () => {
    mockParams = { jobId: 'eu-1' };
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <PhotoScreen />));
    await waitFor(() => expect(screen.getByTestId('tile-image-main')).toBeTruthy());
    expect(screen.getByTestId('tile-image-main').props.source).toEqual({ uri: 'file:///eu-1/main.jpg' });
    expect(screen.getByTestId('photo-order-code')).toHaveTextContent('Order ABC123');
    fireEvent.press(screen.getByTestId('save-main'));
    await waitFor(() => expect(screen.getByTestId('status-main')).toHaveTextContent('Saved.'));
    expect(mockSave).toHaveBeenCalledWith('eu-1', 'main');
    fireEvent.press(screen.getByTestId('share-main'));
    expect(mockShare).toHaveBeenCalledWith('eu-1', 'main');
  });

  it('shows an error when saving fails', async () => {
    mockParams = { jobId: 'eu-1' };
    mockSave.mockRejectedValueOnce(new Error('denied'));
    await render(withClient(fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]), <PhotoScreen />));
    await waitFor(() => expect(screen.getByTestId('save-main')).toBeTruthy());
    fireEvent.press(screen.getByTestId('save-main'));
    await waitFor(() => expect(screen.getByTestId('status-main')).toHaveTextContent('Could not save this file.'));
  });

  it('shows a PDF tile without a Save button', async () => {
    mockParams = { jobId: 'eu-1' };
    const client = fakeClient([{ jobId: 'eu-1', orderCode: 'ABC123' }]);
    const files = await client.downloads.list();
    (client.downloads as { list: unknown }).list = async () => [
      ...files,
      { ...files[0], code: 'sheet-pdf', mimeType: 'application/pdf', localUri: 'file:///eu-1/sheet.pdf' },
    ];
    await render(withClient(client, <PhotoScreen />));
    await waitFor(() => expect(screen.getByTestId('tile-pdf-sheet-pdf')).toBeTruthy());
    expect(screen.queryByTestId('save-sheet-pdf')).toBeNull();
    expect(screen.getByTestId('share-sheet-pdf')).toBeTruthy();
  });
});

describe('RootLayout', () => {
  it('shows the configuration error instead of the app for invalid settings', async () => {
    mockSettings = { ok: false, problems: ['EXPO_PUBLIC_SNAP4ID_PARTNER_ID: required'] };
    await render(<RootLayout />);
    expect(screen.getByTestId('config-error')).toBeTruthy();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('starts the client once and mounts <Snap4IdResume>', async () => {
    mockSettings = {
      ok: true,
      settings: {
        origin: 'https://snap4.id',
        trustedOrigins: [],
        partnerId: 'my-partner',
        purchases: 'built-in',
        trust: 'verifier',
        backendUrl: undefined,
        testStore: false,
      },
    };
    const view = await render(<RootLayout />);
    await view.rerender(<RootLayout />);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockResume).toHaveBeenCalled();
  });
});
