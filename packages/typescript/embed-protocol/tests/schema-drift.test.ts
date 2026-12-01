import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '../src/errors';
import { SCHEMA_DIR, buildSchemas } from '../scripts/export-schema';

function onDisk(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, onDisk(full, `${prefix}${name}/`));
    else out[`${prefix}${name}`] = readFileSync(full, 'utf8');
  }
  return out;
}

describe('JSON Schema export', () => {
  const generated = buildSchemas();
  const committed = onDisk(SCHEMA_DIR);

  it('matches the committed files exactly (regenerate: npm run --workspace packages/embed-protocol schema)', () => {
    const missing = Object.keys(generated).filter((p) => !(p in committed));
    const extra = Object.keys(committed).filter((p) => !(p in generated));
    const differing = Object.keys(generated).filter((p) => p in committed && committed[p] !== generated[p]);
    expect({ missing, extra, differing }).toEqual({ missing: [], extra: [], differing: [] });
  });

  it('is deterministic', () => {
    expect(buildSchemas()).toEqual(generated);
  });

  it('pins the purchase.request job id and payment reference patterns', () => {
    const schema = JSON.parse(generated['page-to-host/purchase.request.schema.json']!);
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.properties.paymentRef.pattern).toContain('-4[0-9a-f]{3}-[89ab]');
    expect(schema.properties.jobId.pattern).toBeTruthy();
  });

  it('exports the page error schema as a oneOf of const codes with fatal', () => {
    const schema = JSON.parse(generated['page-to-host/error.schema.json']!);
    const members = (schema.oneOf ?? schema.anyOf) as Array<{ properties: Record<string, { const?: unknown }> }>;
    expect(Array.isArray(schema.oneOf)).toBe(true);
    for (const member of members) {
      expect(typeof member.properties.code!.const).toBe('string');
      expect(typeof member.properties.fatal!.const).toBe('boolean');
    }
  });

  it('serialises the error code table', () => {
    expect(JSON.parse(generated['error-codes.json']!)).toEqual(JSON.parse(JSON.stringify(ErrorCodes)));
  });
});
