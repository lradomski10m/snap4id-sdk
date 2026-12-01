/**
 * The job id path parameter check, read from the contract document (never a second copy of the pattern): a call with
 * an id outside the pattern sends nothing and throws `InvalidArgumentError`.
 */
import { InvalidArgumentError } from './errors';
import { partnerApiDocument } from './generated/document';
import type { OperationId } from './schemas';

interface ParameterObject {
  readonly name: string;
  readonly schema?: { readonly pattern?: string };
}

const patterns = new Map<string, RegExp>();

function jobIdPattern(path: string): RegExp {
  let re = patterns.get(path);
  if (re === undefined) {
    const item = (
      partnerApiDocument.paths as unknown as Record<string, Record<string, { parameters?: ParameterObject[] }>>
    )[path];
    const source = Object.values(item ?? {})
      .flatMap((op) => op.parameters ?? [])
      .find((p) => p.name === 'jobId')?.schema?.pattern;
    if (source === undefined) throw new Error(`partner-api: no jobId pattern for ${path} in the contract document`);
    re = new RegExp(source);
    patterns.set(path, re);
  }
  return re;
}

/** Throws `InvalidArgumentError` unless `jobId` is a string matching the contract's `jobId` pattern for `path`. */
export function assertJobId(operation: OperationId, path: string, jobId: unknown): asserts jobId is string {
  if (typeof jobId !== 'string' || !jobIdPattern(path).test(jobId)) {
    throw new InvalidArgumentError({
      operation,
      attempts: 0,
      message: `partner-api ${operation}: jobId must match the Snap4ID job id pattern (got ${JSON.stringify(jobId)})`,
    });
  }
}
