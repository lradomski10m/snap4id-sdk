import { describe, expect, it } from 'vitest';
import {
  ErrorCode,
  ErrorCodes,
  ErrorCodeSchema,
  ErrorDirection,
  HostErrorCodeSchema,
  HostErrorSchema,
  PageErrorCodeSchema,
  PageErrorSchema,
  errorCodeInfo,
  errorCodesFor,
  isErrorCode,
  type ErrorPayloadFor,
  type HostError,
  type PageError,
} from '../src/errors';

const PAYMENT_REF = '3f2b8c1e-9d4a-4b7e-a1c2-5e6f7a8b9c0d';
const PAGE = ErrorDirection.pageToHost;
const HOST = ErrorDirection.hostToPage;

/** The frozen table of error codes, written out independently of src/errors.ts. */
const EXPECTED: Record<string, { fatal: boolean; directions: string[]; paymentRef?: true }> = {
  embed_unavailable: { fatal: true, directions: [PAGE] },
  handshake_timeout: { fatal: true, directions: [PAGE] },
  unsupported_protocol: { fatal: true, directions: [PAGE, HOST] },
  job_not_found: { fatal: true, directions: [PAGE] },
  processing_failed: { fatal: false, directions: [PAGE] },
  unlock_rejected: { fatal: false, directions: [PAGE] },
  duplicate_purchase: { fatal: false, directions: [PAGE], paymentRef: true },
  artifacts_unavailable: { fatal: false, directions: [PAGE] },
  maintenance: { fatal: false, directions: [PAGE] },
  invalid_message: { fatal: false, directions: [PAGE, HOST] },
};

const schemaFor = { [PAGE]: PageErrorSchema, [HOST]: HostErrorSchema } as const;
const codeSchemaFor = { [PAGE]: PageErrorCodeSchema, [HOST]: HostErrorCodeSchema } as const;

function validPayload(code: string): Record<string, unknown> {
  const spec = EXPECTED[code]!;
  return spec.paymentRef ? { code, fatal: spec.fatal, paymentRef: PAYMENT_REF } : { code, fatal: spec.fatal };
}

describe('error codes', () => {
  it('declares exactly the frozen codes (a new code needs a row in EXPECTED, and so a test)', () => {
    expect(Object.keys(ErrorCodes).sort()).toEqual(Object.keys(EXPECTED).sort());
    expect(ErrorCodeSchema.options.slice().sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('exports each code as a constant equal to its name', () => {
    for (const code of Object.keys(EXPECTED)) expect((ErrorCode as Record<string, string>)[code]).toBe(code);
    expect(Object.isFrozen(ErrorCode)).toBe(true);
  });

  it('splits the codes by direction', () => {
    const page = Object.keys(EXPECTED).filter((c) => EXPECTED[c]!.directions.includes(PAGE));
    const host = Object.keys(EXPECTED).filter((c) => EXPECTED[c]!.directions.includes(HOST));
    expect(errorCodesFor(PAGE)).toEqual(page);
    expect(errorCodesFor(HOST)).toEqual(host);
    expect(host.sort()).toEqual(['invalid_message', 'unsupported_protocol']);
    expect(PageErrorCodeSchema.options.slice().sort()).toEqual(page.sort());
    expect(HostErrorCodeSchema.options.slice().sort()).toEqual(host);
  });

  it('isErrorCode accepts only declared codes', () => {
    expect(isErrorCode('maintenance')).toBe(true);
    expect(isErrorCode('save_failed')).toBe(false);
    expect(isErrorCode('toString')).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });

  it('rejects an unknown code in both directions', () => {
    for (const schema of [PageErrorSchema, HostErrorSchema]) {
      expect(schema.safeParse({ code: 'save_failed', fatal: false }).success).toBe(false);
      expect(schema.safeParse({ code: '', fatal: false }).success).toBe(false);
      expect(schema.safeParse({ fatal: false }).success).toBe(false);
    }
    expect(ErrorCodeSchema.safeParse('save_failed').success).toBe(false);
  });

  describe.each(Object.keys(EXPECTED))('%s', (code) => {
    const spec = EXPECTED[code]!;

    it('has the contract fatality and directions', () => {
      expect(isErrorCode(code)).toBe(true);
      const info = errorCodeInfo(code as ErrorCode);
      expect(info.fatal).toBe(spec.fatal);
      expect([...info.directions].sort()).toEqual([...spec.directions].sort());
    });

    for (const direction of [PAGE, HOST]) {
      const allowed = spec.directions.includes(direction);
      it(`is ${allowed ? 'accepted' : 'rejected'} ${direction}`, () => {
        const parsed = schemaFor[direction].safeParse(validPayload(code));
        expect(parsed.success).toBe(allowed);
        expect(codeSchemaFor[direction].safeParse(code).success).toBe(allowed);
        if (allowed && parsed.success) expect(parsed.data).toEqual(validPayload(code));
      });

      if (!allowed) continue;

      it(`rejects the wrong fatal ${direction}`, () => {
        const schema = schemaFor[direction];
        expect(schema.safeParse({ ...validPayload(code), fatal: !spec.fatal }).success).toBe(false);
        expect(schema.safeParse({ ...validPayload(code), fatal: undefined }).success).toBe(false);
        expect(schema.safeParse({ ...validPayload(code), fatal: 'true' }).success).toBe(false);
      });

      it(`takes an optional string message ${direction}`, () => {
        const schema = schemaFor[direction];
        const withMessage = schema.safeParse({ ...validPayload(code), message: 'for logs' });
        expect(withMessage.success && (withMessage.data as { message?: string }).message).toBe('for logs');
        expect(schema.safeParse({ ...validPayload(code), message: 7 }).success).toBe(false);
      });

      if (spec.paymentRef) {
        it(`requires a lower-case UUID v4 paymentRef ${direction}`, () => {
          const schema = schemaFor[direction];
          const { paymentRef: _ref, ...without } = validPayload(code);
          expect(schema.safeParse(without).success).toBe(false);
          expect(schema.safeParse({ ...without, paymentRef: PAYMENT_REF.toUpperCase() }).success).toBe(false);
          expect(schema.safeParse({ ...without, paymentRef: '3f2b8c1e-9d4a-1b7e-a1c2-5e6f7a8b9c0d' }).success).toBe(
            false,
          );
          expect(schema.safeParse({ ...without, paymentRef: 'not-a-ref' }).success).toBe(false);
          expect(schema.safeParse({ ...without, paymentRef: PAYMENT_REF }).success).toBe(true);
        });
      } else {
        it(`strips a paymentRef ${direction}`, () => {
          const parsed = schemaFor[direction].safeParse({ ...validPayload(code), paymentRef: PAYMENT_REF });
          expect(parsed.success).toBe(true);
          if (parsed.success) expect(parsed.data).not.toHaveProperty('paymentRef');
        });
      }

      it(`strips unknown keys ${direction}`, () => {
        const parsed = schemaFor[direction].safeParse({ ...validPayload(code), extra: 1 });
        expect(parsed.success).toBe(true);
        if (parsed.success) expect(parsed.data).not.toHaveProperty('extra');
      });
    }
  });

  it('types the payload union per code', () => {
    const duplicate: ErrorPayloadFor<'duplicate_purchase'> = {
      code: 'duplicate_purchase',
      fatal: false,
      paymentRef: PAYMENT_REF,
    };
    const page: PageError = duplicate;
    const host: HostError = { code: 'unsupported_protocol', fatal: true };
    // @ts-expect-error `maintenance` is never sent by the host
    const wrongDirection: HostError = { code: 'maintenance', fatal: false };
    // @ts-expect-error `job_not_found` is fatal
    const wrongFatal: PageError = { code: 'job_not_found', fatal: false };
    // @ts-expect-error `duplicate_purchase` needs a paymentRef
    const missingRef: PageError = { code: 'duplicate_purchase', fatal: false };
    expect([page, host, wrongDirection, wrongFatal, missingRef]).toHaveLength(5);
  });
});
