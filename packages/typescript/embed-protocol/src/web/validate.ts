/**
 * Validates a value against one of the generated schemas (`generated/web-schemas.ts`) without a library: the web script
 * ships no third-party code. It knows exactly the keywords those schemas use (`scripts/web-schemas.ts` refuses any
 * other) and is not a general JSON Schema validator. A parity test holds it to Zod: same verdict, same output.
 */
import type { Check } from '../envelope';

export interface WebSchema {
  readonly type?: 'object' | 'array' | 'string' | 'number' | 'boolean';
  readonly const?: string | number | boolean;
  readonly enum?: readonly string[];
  readonly properties?: Readonly<Record<string, WebSchema>>;
  readonly required?: readonly string[];
  readonly items?: WebSchema;
  readonly minItems?: number;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly oneOf?: readonly WebSchema[];
  /** An absolute `http` or `https` URL. The output has no surrounding space, tab or line break. */
  readonly format?: 'uri';
}

class Mismatch extends Error {}
const expect = (condition: boolean, at: string, what: string): void => {
  if (!condition) throw new Mismatch(at ? `${at}: ${what}` : what);
};

function read(schema: WebSchema, value: unknown, at: string): unknown {
  if (schema.oneOf) {
    for (const option of schema.oneOf) {
      try {
        return read(option, value, at);
      } catch (error) {
        if (!(error instanceof Mismatch)) throw error;
      }
    }
    expect(false, at, 'no variant matches');
  }
  if (schema.const !== undefined) expect(value === schema.const, at, `expected ${schema.const}`);
  if (schema.enum) expect(schema.enum.includes(value as string), at, `expected one of ${schema.enum.join(', ')}`);

  switch (schema.type) {
    case undefined:
      return value;
    case 'object': {
      expect(typeof value === 'object' && value !== null && !Array.isArray(value), at, 'expected an object');
      const source = value as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [key, property] of Object.entries(schema.properties ?? {})) {
        const path = at ? `${at}.${key}` : key;
        if (Object.hasOwn(source, key)) out[key] = read(property, source[key], path);
        else expect(!schema.required?.includes(key), path, 'missing');
      }
      return out;
    }
    case 'array': {
      expect(Array.isArray(value), at, 'expected an array');
      const list = value as unknown[];
      expect(list.length >= (schema.minItems ?? 0), at, 'too few items');
      return list.map((item, i) => read(schema.items ?? {}, item, `${at}.${i}`));
    }
    case 'string': {
      expect(typeof value === 'string', at, 'expected text');
      const text = value as string;
      expect(text.length >= (schema.minLength ?? 0), at, 'too short');
      if (schema.pattern) expect(new RegExp(schema.pattern).test(text), at, 'wrong format');
      return schema.format === 'uri' ? readUrl(text, at) : text;
    }
    case 'number':
      expect(Number.isFinite(value), at, 'expected a number');
      return value;
    case 'boolean':
      expect(typeof value === 'boolean', at, 'expected true or false');
      return value;
  }
}

function readUrl(text: string, at: string): string {
  const url = text.trim();
  // `http:example.com` would parse, too.
  expect(/^https?:\/\//i.test(url), at, 'expected an http or https URL');
  try {
    new URL(url);
  } catch {
    expect(false, at, 'expected an http or https URL');
  }
  // The URL parser ignores these characters, so what follows the check must not see them either.
  return url.replace(/[\t\n\r]/g, '');
}

/** A check for `parseEnvelope`: the value without unknown keys, or the first problem with its place. */
export function checkAgainst(schema: WebSchema): Check {
  return (value) => {
    try {
      return { ok: true, data: read(schema, value, '') };
    } catch (error) {
      if (error instanceof Mismatch) return { ok: false, error: error.message };
      throw error;
    }
  };
}
