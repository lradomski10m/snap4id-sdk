/** `unlock(jobId, input, options)`: validate, send one signed `POST`, check `job_id`. */
import { InvalidArgumentError, InvalidResponseError } from './errors';
import { assertJobId } from './job-id';
import { contractOperations, validateRequest } from './schemas';
import { encodeJson, type Transport } from './transport';
import type { UnlockInput, UnlockResponse } from './types';

export interface CallOptions {
  signal?: AbortSignal;
}

export async function unlock(
  transport: Transport,
  jobId: string,
  input: UnlockInput,
  options: CallOptions = {},
): Promise<UnlockResponse> {
  const op = contractOperations.unlockJob;
  assertJobId('unlockJob', op.path, jobId);
  const checked = validateRequest('unlockJob', input);
  if (!checked.ok) {
    throw new InvalidArgumentError({
      operation: 'unlockJob',
      attempts: 0,
      message: `partner-api unlockJob: input is not a valid UnlockRequest: ${checked.errors
        .map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`)
        .join('; ')}`,
      validationErrors: checked.errors,
    });
  }
  const response = await transport.send({
    operation: 'unlockJob',
    method: op.method,
    path: op.path.replace('{jobId}', jobId),
    body: encodeJson(input),
    signal: options.signal,
  });
  const body = response.body as UnlockResponse;
  if (body.job_id !== jobId) {
    throw new InvalidResponseError({
      operation: 'unlockJob',
      status: response.status,
      attempts: response.attempts,
      requestId: response.requestId,
      message: `partner-api unlockJob: response job_id ${body.job_id} does not match the requested ${jobId}`,
    });
  }
  return body;
}
