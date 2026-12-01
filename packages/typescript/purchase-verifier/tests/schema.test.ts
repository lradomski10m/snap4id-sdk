import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCHEMA_DIR, buildSchemas } from '../scripts/export-schema';

describe('JSON Schema export', () => {
  const generated = buildSchemas();
  const committed = Object.fromEntries(
    readdirSync(SCHEMA_DIR).map((name) => [name, readFileSync(join(SCHEMA_DIR, name), 'utf8')]),
  );

  it('matches the committed files exactly (regenerate: npm run --workspace packages/purchase-verifier schema)', () => {
    const missing = Object.keys(generated).filter((p) => !(p in committed));
    const extra = Object.keys(committed).filter((p) => !(p in generated));
    const differing = Object.keys(generated).filter((p) => p in committed && committed[p] !== generated[p]);
    expect({ missing, extra, differing }).toEqual({ missing: [], extra: [], differing: [] });
  });

  it('exports the three owned formats', () => {
    expect(Object.keys(generated).sort()).toEqual([
      'partner-config.schema.json',
      'unlock-key.schema.json',
      'verification-request.schema.json',
    ]);
  });

  it('is strict wherever the format is strict', () => {
    const config = JSON.parse(generated['partner-config.schema.json']!);
    expect(config.additionalProperties).toBe(false);
    expect(config.properties.apps.additionalProperties).toBe(false);
    expect(config.properties.apps.minProperties).toBe(1);
    expect(config.properties.apps.properties.ios.additionalProperties).toBe(false);
    expect(config.properties.apps.properties.android.additionalProperties).toBe(false);
    expect(config.properties.allowed_environments.uniqueItems).toBe(true);
    expect(config.properties.allowed_environments.items.enum).toEqual(['production', 'sandbox', 'xcode', 'test']);
    expect(config.required).toEqual(['partner_id', 'apps', 'allowed_environments']);
    const key = JSON.parse(generated['unlock-key.schema.json']!);
    expect(key.additionalProperties).toBe(false);
    expect(key.required).toEqual(['key_id', 'private_key_pem']);
  });

  it('leaves unknown request fields open and pins the identifier patterns', () => {
    const request = JSON.parse(generated['verification-request.schema.json']!);
    expect(request.additionalProperties).not.toBe(false);
    expect(request.required).toEqual(['partner_id', 'job_id', 'payment_ref', 'receipt']);
    expect(request.properties.partner_id.pattern).toBe('^[a-z0-9][a-z0-9-]{1,31}$');
    expect(request.properties.payment_ref.pattern).toContain('-4[0-9a-f]{3}-[89ab]');
    expect(request.properties.receipt.oneOf).toHaveLength(3);
  });
});
