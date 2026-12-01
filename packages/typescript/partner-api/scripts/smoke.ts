/**
 * DEV smoke: `npm run --workspace packages/partner-api smoke`. Not in CI (needs a registered key).
 * Env: PARTNER_API_BASE_URL, PARTNER_ID, PARTNER_KEY_ID, PARTNER_PRIVATE_KEY_FILE (PKCS#8 PEM path), SMOKE_JOB_ID;
 * optional SMOKE_FOREIGN_JOB_ID, and for the unlock part SMOKE_PAYMENT_REF, SMOKE_TRANSACTION_ID, SMOKE_PRODUCT_ID
 * (+ SMOKE_PLATFORM / SMOKE_ENVIRONMENT, default `test`). One `ok` / `FAIL` line per assertion; exit 0 / 1.
 * Reads the key file; writes nothing.
 */
import { readFileSync } from 'node:fs';
import { NotFoundError, createPartnerClient, isPartnerApiError, type UnlockInput } from '../src';
import { validateResponse } from '../src/schemas';

let failed = false;
function report(name: string, ok: boolean, detail?: unknown): void {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `: ${String(detail)}`}`);
}

async function check(name: string, fn: () => Promise<boolean | undefined>): Promise<void> {
  try {
    report(name, (await fn()) !== false);
  } catch (error) {
    report(name, false, isPartnerApiError(error) ? `${error.code} ${error.message}` : error);
  }
}

function env(name: string, required: true): string;
function env(name: string, required?: false): string | undefined;
function env(name: string, required = false): string | undefined {
  const value = process.env[name];
  if (required && (value === undefined || value === '')) {
    console.error(`FAIL missing env ${name}`);
    process.exit(1);
  }
  return value === '' ? undefined : value;
}

async function main(): Promise<void> {
  const client = createPartnerClient({
    baseUrl: env('PARTNER_API_BASE_URL', true),
    partnerId: env('PARTNER_ID', true),
    keyId: env('PARTNER_KEY_ID', true),
    privateKey: readFileSync(env('PARTNER_PRIVATE_KEY_FILE', true), 'utf8'),
  });
  const jobId = env('SMOKE_JOB_ID', true);

  await check('getJob answers a schema-valid job', async () => {
    const job = await client.getJob(jobId);
    const valid = validateResponse('getJob', 200, job);
    return job.job_id === jobId && valid.ok;
  });

  const foreign = env('SMOKE_FOREIGN_JOB_ID');
  if (foreign !== undefined) {
    await check('getJob of another partner’s job is not_found', async () => {
      try {
        await client.getJob(foreign);
      } catch (error) {
        return error instanceof NotFoundError;
      }
      return false;
    });
  }

  const paymentRef = env('SMOKE_PAYMENT_REF');
  const transactionId = env('SMOKE_TRANSACTION_ID');
  const productId = env('SMOKE_PRODUCT_ID');
  if (paymentRef !== undefined && transactionId !== undefined && productId !== undefined) {
    const input = {
      payment_ref: paymentRef,
      platform: env('SMOKE_PLATFORM') ?? 'test',
      product_id: productId,
      transaction_id: transactionId,
      environment: env('SMOKE_ENVIRONMENT') ?? 'test',
    } as UnlockInput;
    let first: unknown;
    await check('unlock succeeds', async () => {
      const response = await client.unlock(jobId, input);
      first = response;
      return response.job_id === jobId && response.status === 'paid';
    });
    await check('a second unlock returns the same body', async () => {
      return JSON.stringify(await client.unlock(jobId, input)) === JSON.stringify(first);
    });
    await check('getJob shows paid: true with artifacts once links are ready', async () => {
      const job = await client.getJob(jobId);
      return job.paid && (job.artifacts?.length ?? 0) > 0;
    });
  } else {
    console.log('skip unlock assertions (SMOKE_PAYMENT_REF, SMOKE_TRANSACTION_ID, SMOKE_PRODUCT_ID not all set)');
  }
}

main()
  .catch((error: unknown) => {
    console.log(`FAIL smoke: ${String(error)}`);
    failed = true;
  })
  .finally(() => process.exit(failed ? 1 : 0));
