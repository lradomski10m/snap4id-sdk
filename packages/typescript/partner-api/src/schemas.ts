/**
 * Run-time validation against the embedded OpenAPI document. The document is added to one Ajv 2020-12
 * instance under {@link PARTNER_API_SCHEMA_ID} and each validator is compiled lazily, once, by JSON pointer into it,
 * so no schema is copied out or rewritten. Operations, their paths and their error codes are read from the document
 * too, so this file cannot drift from the contract.
 */
import Ajv2020 from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { partnerApiDocument } from './generated/document';

/** The id the document is registered under; validator ids are this plus a JSON pointer fragment. */
export const PARTNER_API_SCHEMA_ID = 'https://snap4.id/contracts/partner-api.openapi.json';

type Doc = typeof partnerApiDocument;
type PathOperations = { [P in keyof Doc['paths']]: Doc['paths'][P][keyof Doc['paths'][P]] }[keyof Doc['paths']];
/** The `operationId`s of the document's paths (`unlockJob`, `getJob`, `getWebhookKeys`). */
export type OperationId = PathOperations extends infer O ? (O extends { operationId: infer Id } ? Id : never) : never;

export type ValidationResult = { ok: true } | { ok: false; errors: ErrorObject[] };

export interface ContractOperation {
  operationId: OperationId;
  /** Upper-case HTTP method. */
  method: string;
  /** Path template, e.g. `/api/v1/partner/jobs/{jobId}`. */
  path: string;
  /** JSON pointer of the `application/json` request body schema, if the operation has one. */
  requestPointer?: string;
  /** Status key (`200`, `4XX`, `default`, …) → JSON pointer of its `application/json` schema, or `null` (no body). */
  responses: Readonly<Record<string, string | null>>;
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

function escapeToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

interface MediaObject {
  readonly schema?: unknown;
}
interface ResponseObject {
  readonly content?: Readonly<Record<string, MediaObject>>;
}
interface OperationObject {
  readonly operationId: string;
  readonly requestBody?: { readonly content?: Readonly<Record<string, MediaObject>> };
  readonly responses: Readonly<Record<string, ResponseObject>>;
}

function jsonSchemaPointer(content: Readonly<Record<string, MediaObject>> | undefined, base: string): string | null {
  return content?.['application/json']?.schema === undefined ? null : `${base}/content/application~1json/schema`;
}

function readOperations(): Readonly<Record<OperationId, ContractOperation>> {
  const out: Partial<Record<OperationId, ContractOperation>> = {};
  const paths = partnerApiDocument.paths as unknown as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  for (const [path, item] of Object.entries(paths)) {
    for (const method of METHODS) {
      const op = item[method] as OperationObject | undefined;
      if (op === undefined) continue;
      const base = `#/paths/${escapeToken(path)}/${method}`;
      const responses: Record<string, string | null> = {};
      for (const [status, response] of Object.entries(op.responses)) {
        responses[status] = jsonSchemaPointer(response.content, `${base}/responses/${escapeToken(status)}`);
      }
      const requestPointer = jsonSchemaPointer(op.requestBody?.content, `${base}/requestBody`);
      out[op.operationId as OperationId] = {
        operationId: op.operationId as OperationId,
        method: method.toUpperCase(),
        path,
        ...(requestPointer === null ? {} : { requestPointer }),
        responses,
      };
    }
  }
  return out as Record<OperationId, ContractOperation>;
}

/** Every path operation of the contract, by `operationId` (method, path template, schema pointers). */
export const contractOperations: Readonly<Record<OperationId, ContractOperation>> = readOperations();

function readErrorCodes(): Record<OperationId, Partial<Record<number, readonly string[]>>> {
  const out = {} as Record<OperationId, Partial<Record<number, readonly string[]>>>;
  const paths = partnerApiDocument.paths as unknown as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  for (const op of Object.values(contractOperations) as ContractOperation[]) {
    const raw = paths[op.path]![op.method.toLowerCase()] as OperationObject;
    const byStatus: Partial<Record<number, readonly string[]>> = {};
    for (const [status, response] of Object.entries(raw.responses)) {
      if (!/^[45]\d\d$/.test(status)) continue;
      const schema = response.content?.['application/json']?.schema as
        { properties?: { error?: { properties?: { code?: { enum?: readonly string[] } } } } } | undefined;
      const codes = schema?.properties?.error?.properties?.code?.enum;
      if (codes !== undefined) byStatus[Number(status)] = Object.freeze([...codes]);
    }
    out[op.operationId] = Object.freeze(byStatus);
  }
  return Object.freeze(out);
}

/** The error codes the contract lists, by operation and HTTP status (from each error body's `code` enum). */
export const contractErrorCodes: Readonly<Record<OperationId, Partial<Record<number, readonly string[]>>>> =
  readErrorCodes();

let ajv: Ajv2020 | undefined;
const validators = new Map<string, ValidateFunction>();

function validator(pointer: string): ValidateFunction {
  let compiled = validators.get(pointer);
  if (compiled === undefined) {
    if (ajv === undefined) {
      ajv = new Ajv2020({ strict: false, allErrors: true });
      // ajv-formats resolves its own copy of ajv 8 (the root copy is ESLint's ajv 6); the instance API is the same.
      addFormats(ajv as unknown as Parameters<typeof addFormats>[0], ['uri', 'date-time']);
      ajv.addSchema(partnerApiDocument as unknown as object, PARTNER_API_SCHEMA_ID);
    }
    compiled = ajv.getSchema(`${PARTNER_API_SCHEMA_ID}${pointer}`);
    if (compiled === undefined) throw new Error(`partner-api: no schema at ${pointer} in the contract document`);
    validators.set(pointer, compiled);
  }
  return compiled;
}

function run(pointer: string, body: unknown): ValidationResult {
  const validate = validator(pointer);
  return validate(body) ? { ok: true } : { ok: false, errors: [...(validate.errors ?? [])] };
}

function contractError(keyword: string, message: string, params: Record<string, unknown>): ValidationResult {
  return { ok: false, errors: [{ instancePath: '', schemaPath: '#', keyword, params, message }] };
}

/** Validate a request body against its operation's `application/json` request schema. */
export function validateRequest(operationId: 'unlockJob', body: unknown): ValidationResult {
  const pointer = contractOperations[operationId].requestPointer;
  if (pointer === undefined) throw new Error(`partner-api: ${operationId} has no request body in the contract`);
  return run(pointer, body);
}

/**
 * Validate a response body for `(operationId, status)`. The status is matched exactly, then by its class (`5XX`),
 * then `default`; a response the contract declares without a body (the `5XX`s) accepts any body. A status the
 * contract does not list for the operation fails with keyword `status`.
 */
export function validateResponse(operationId: OperationId, status: number, body: unknown): ValidationResult {
  const { responses } = contractOperations[operationId];
  const key = [String(status), `${Math.floor(status / 100)}XX`, 'default'].find((k) => k in responses);
  if (key === undefined) {
    return contractError('status', `status ${status} is not in the contract for ${operationId}`, { status });
  }
  const pointer = responses[key];
  return pointer === null || pointer === undefined ? { ok: true } : run(pointer, body);
}

/** Validate a `job.paid` webhook body (`JobPaidEvent`: no extra fields, `type: 'job.paid'`). */
export function validateJobPaidEvent(body: unknown): ValidationResult {
  return run('#/components/schemas/JobPaidEvent', body);
}

/** Validate a `GET /api/v1/partner/webhook-keys` body (`WebhookKeys`). */
export function validateWebhookKeys(body: unknown): ValidationResult {
  return run('#/components/schemas/WebhookKeys', body);
}
