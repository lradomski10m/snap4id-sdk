/**
 * Contract fixtures: every request and response body the unit tests use lives in `fixtures/` as
 * `<operationId>.<status>.<name>.json` (`status` is `request` for a request body; `jobPaidEvent.event.*` are webhook
 * bodies). Valid ones pass the `./contract` validators, each file in `fixtures/invalid/` fails for one reason.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contractOperations,
  validateJobPaidEvent,
  validateRequest,
  validateResponse,
  validateWebhookKeys,
  type OperationId,
  type ValidationResult,
} from '../../src/contract';

const DIR = new URL('./fixtures/', import.meta.url).pathname;

interface Fixture {
  file: string;
  operation: string;
  status: string;
  body: unknown;
}

function load(dir: string): Fixture[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      const [operation = '', status = ''] = file.split('.');
      return { file, operation, status, body: JSON.parse(readFileSync(join(dir, file), 'utf8')) as unknown };
    });
}

function validate({ operation, status, body }: Fixture): ValidationResult {
  if (operation === 'jobPaidEvent') return validateJobPaidEvent(body);
  const id = operation as OperationId;
  if (!(id in contractOperations)) throw new Error(`fixture names an unknown operation: ${operation}`);
  if (status === 'request') return validateRequest('unlockJob', body);
  const code = Number(status);
  const result = validateResponse(id, code, body);
  // The same body also goes through the dedicated webhook keys validator.
  if (id === 'getWebhookKeys' && code === 200) {
    expect(validateWebhookKeys(body).ok).toBe(result.ok);
  }
  return result;
}

const valid = load(DIR);
const invalid = load(join(DIR, 'invalid'));

describe('contract fixtures', () => {
  it('has fixtures for every operation, success and each documented error status', () => {
    expect(valid.length).toBeGreaterThan(10);
    for (const [id, op] of Object.entries(contractOperations)) {
      for (const status of Object.keys(op.responses).filter((s) => /^\d+$/.test(s))) {
        expect(
          valid.some((f) => f.operation === id && f.status === status),
          `${id} ${status}`,
        ).toBe(true);
      }
    }
    expect(valid.some((f) => f.operation === 'jobPaidEvent')).toBe(true);
  });

  it.each(valid.map((f) => [f.file, f] as const))('valid: %s passes', (_name, fixture) => {
    const result = validate(fixture);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it.each(invalid.map((f) => [f.file, f] as const))('invalid: %s fails', (_name, fixture) => {
    expect(validate(fixture).ok).toBe(false);
  });
});
