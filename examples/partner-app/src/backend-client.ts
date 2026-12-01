import { AlreadyPaidError } from '@snap4id-sdk/app-embed';
import type { Money, Receipt } from '@snap4id-sdk/embed-protocol';

/**
 * Backend trust: your backend verifies the receipt and unlocks the job at Snap4ID, then answers. This is the app's
 * `onVerifyPurchase`: resolve once the job is unlocked, reject otherwise. The component calls it again for the same
 * purchase after a failure (and on the next start), so your backend must treat a repeat as the same purchase.
 *
 * The component gives the callback 15 s; this request gives up at 12 s so the component reports the backend's own
 * answer, not its timeout. Add your user's authentication to the request here.
 */
const REQUEST_TIMEOUT_MS = 12_000;

export interface PurchaseContext {
  jobId: string;
  paymentRef: string;
  price?: Money;
}

export function verifyWithBackend(baseUrl: string): (receipt: Receipt, context: PurchaseContext) => Promise<void> {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/purchases`;
  return async (receipt, { jobId, paymentRef, price }) => {
    // AbortController + timer: `AbortSignal.timeout` is missing from some React Native runtimes.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jobId, paymentRef, receipt, ...(price ? { price } : {}) }),
        signal: controller.signal,
      });
      if (response.status === 200) return;
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      const code = body.error ?? `backend_${response.status}`;
      // The job was paid by another transaction: the component reports a duplicate purchase (to be refunded).
      if (response.status === 409 && code === 'already_paid') throw new AlreadyPaidError();
      throw new Error(code);
    } catch (error) {
      if (controller.signal.aborted) throw new Error('timeout');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}
