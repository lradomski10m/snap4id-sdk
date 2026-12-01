/** `getJob(jobId, options)`: one signed `GET` with an empty body; `503` is retried. */
import { InvalidResponseError } from './errors';
import { assertJobId } from './job-id';
import { contractOperations } from './schemas';
import type { Transport } from './transport';
import type { CallOptions } from './unlock';
import type { PartnerJob } from './types';

export async function getJob(transport: Transport, jobId: string, options: CallOptions = {}): Promise<PartnerJob> {
  const op = contractOperations.getJob;
  assertJobId('getJob', op.path, jobId);
  const response = await transport.send({
    operation: 'getJob',
    method: op.method,
    path: op.path.replace('{jobId}', jobId),
    signal: options.signal,
  });
  const body = response.body as PartnerJob;
  if (body.job_id !== jobId) {
    throw new InvalidResponseError({
      operation: 'getJob',
      status: response.status,
      attempts: response.attempts,
      requestId: response.requestId,
      message: `partner-api getJob: response job_id ${body.job_id} does not match the requested ${jobId}`,
    });
  }
  return body;
}
