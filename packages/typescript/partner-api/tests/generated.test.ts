import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRACT_PATH, GENERATED_DIR, SOURCE_HASH_LINE, generate, type GeneratedFiles } from '../scripts/gen-types';
import { partnerApiDocument } from '../src/generated/document';

// Drift test: the committed generated files equal what the generator produces from the contract copy.
const source = readFileSync(CONTRACT_PATH);
const sourceHash = createHash('sha256').update(source).digest('hex');
const names: (keyof GeneratedFiles)[] = ['openapi.ts', 'document.ts'];
const committed = Object.fromEntries(names.map((n) => [n, readFileSync(join(GENERATED_DIR, n), 'utf8')]));

function mutated(edit: (doc: Record<string, any>) => void): string {
  const doc = JSON.parse(source.toString('utf8'));
  edit(doc);
  return JSON.stringify(doc);
}

describe('generated contract files', () => {
  it('match a fresh generation byte for byte (regenerate: npm run --workspace packages/partner-api generate)', async () => {
    const fresh = await generate(source);
    for (const name of names) expect(committed[name], name).toBe(fresh[name]);
  });

  it.each(names)('%s names the contract copy and its SHA-256 in the header', (name) => {
    const text = committed[name]!;
    expect(text).toContain('from contracts/partner-api.openapi.json');
    expect(SOURCE_HASH_LINE.exec(text)?.[1]).toBe(sourceHash);
  });

  it('embeds the document verbatim', () => {
    expect(JSON.parse(JSON.stringify(partnerApiDocument))).toEqual(JSON.parse(source.toString('utf8')));
  });

  it('is deterministic', async () => {
    expect(await generate(source)).toEqual(await generate(source));
  });

  it('fails on a keyword it cannot express rather than emitting a wrong type', async () => {
    const withAllOf = mutated((doc) => {
      doc.components.schemas.UnlockResponse.properties.status = { allOf: [{ const: 'paid' }] };
    });
    await expect(generate(withAllOf)).rejects.toThrow(/unsupported JSON Schema keyword "allOf"/);
    const unionBesideType = mutated((doc) => {
      doc.components.schemas.UnlockResponse.properties.status = { type: 'string', anyOf: [{ const: 'paid' }] };
    });
    await expect(generate(unionBesideType)).rejects.toThrow(/anyOf beside type/);
    const openMap = mutated((doc) => {
      doc.components.schemas.WebhookKeys.additionalProperties = { type: 'string' };
    });
    await expect(generate(openMap)).rejects.toThrow(/open additionalProperties/);
    const danglingRef = mutated((doc) => {
      doc.paths['/api/v1/partner/jobs/{jobId}'].get.responses['200'].content['application/json'].schema.$ref =
        '#/components/schemas/Missing';
    });
    await expect(generate(danglingRef)).rejects.toThrow(/unresolvable \$ref/);
  });

  it.each(['anyOf', 'oneOf'])('emits %s as a union', async (keyword) => {
    const withUnion = mutated((doc) => {
      doc.components.schemas.UnlockResponse.properties.status = { [keyword]: [{ const: 'paid' }, { type: 'null' }] };
    });
    expect((await generate(withUnion))['openapi.ts']).toMatch(/status: 'paid' \| null;/);
  });

  it('changes the header hash when the source changes', async () => {
    const edited = mutated((doc) => {
      doc.info.version = '1.0.1';
    });
    const fresh = await generate(edited);
    expect(SOURCE_HASH_LINE.exec(fresh['openapi.ts'])?.[1]).not.toBe(sourceHash);
  });
});
