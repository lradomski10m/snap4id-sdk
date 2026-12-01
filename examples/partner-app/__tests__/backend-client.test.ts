import { AlreadyPaidError } from '@snap4id-sdk/app-embed';
import { verifyWithBackend } from '../src/backend-client';

const receipt = {
  kind: 'fake',
  testOnly: true,
  transactionId: 't1',
  productId: 'p',
  accountToken: 'a',
  purchasedAt: '2026-11-24T10:00:00Z',
} as const;
const context = { jobId: 'eu-1', paymentRef: 'ref-1', price: { amount_minor: 1999, currency: 'PLN' } };

function answer(status: number, body: unknown = {}): Response {
  return { status, ok: status < 400, json: async () => body } as Response;
}

describe('verifyWithBackend', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => jest.useRealTimers());

  it('posts {jobId, paymentRef, receipt, price?} to /purchases and resolves on 200', async () => {
    fetchMock.mockResolvedValue(answer(200, { unlocked: true }));
    await verifyWithBackend('http://127.0.0.1:8012/')(receipt, context);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8012/purchases');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ ...context, receipt });
  });

  it('omits price when there is none', async () => {
    fetchMock.mockResolvedValue(answer(200));
    await verifyWithBackend('http://b')(receipt, { jobId: 'eu-1', paymentRef: 'ref-1' });
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body).not.toHaveProperty('price');
  });

  it('maps 409 already_paid to AlreadyPaidError', async () => {
    fetchMock.mockResolvedValue(answer(409, { error: 'already_paid' }));
    await expect(verifyWithBackend('http://b')(receipt, context)).rejects.toBeInstanceOf(AlreadyPaidError);
  });

  it.each([
    [409, 'transaction_already_used'],
    [400, 'invalid_receipt'],
    [502, 'unlock_failed'],
  ])('rejects %i with the code %s', async (status, code) => {
    fetchMock.mockResolvedValue(answer(status, { error: code }));
    await expect(verifyWithBackend('http://b')(receipt, context)).rejects.toThrow(code);
  });

  it('rejects after 12 s when the backend does not answer', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const result = verifyWithBackend('http://b')(receipt, context);
    const assertion = expect(result).rejects.toThrow('timeout');
    await jest.advanceTimersByTimeAsync(12_000);
    await assertion;
  });
});
