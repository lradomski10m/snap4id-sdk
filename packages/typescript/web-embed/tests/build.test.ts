// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/build.mjs', import.meta.url));
// A variable address: the build scripts are plain JavaScript without declarations.
const checksModule: string = new URL('../scripts/checks.mjs', import.meta.url).href;

let out: string;
const read = (file: string) => readFileSync(join(out, file), 'utf8');

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'web-embed-build-'));
  // Fails on a size over the limit, third-party code, another host or a type file that needs Zod.
  execFileSync(process.execPath, [script, '--version', '9.8.7-test', '--out', out], { stdio: 'pipe' });
}, 120_000);
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('build', () => {
  it('writes the script and both npm entries, as ESM and CommonJS, with types', () => {
    for (const file of ['browser/v1.js', 'esm/index.js', 'esm/react.js', 'cjs/index.js', 'cjs/react.js'])
      expect(existsSync(join(out, file)), file).toBe(true);
    for (const file of ['types/index.d.ts', 'types/react.d.ts', 'cjs/index.d.ts', 'cjs/react.d.ts'])
      expect(existsSync(join(out, file)), file).toBe(true);
  });

  it('makes a classic script that carries the version', () => {
    const v1 = read('browser/v1.js');
    expect(v1).not.toMatch(/^\s*(import|export)\b/m);
    expect(v1).toContain('9.8.7-test');
    expect(read('esm/index.js')).toContain('9.8.7-test');
  });

  it('names https://snap4.id only in the npm build', () => {
    expect(read('browser/v1.js')).not.toContain('snap4.id');
    expect(read('esm/index.js')).toContain('https://snap4.id');
  });

  it('keeps one copy of the session code: the React entry imports the npm one', () => {
    expect(read('esm/react.js')).toMatch(/^["']use client["']/);
    expect(read('esm/index.js')).not.toMatch(/^["']use client["']/);
  });

  it('exports only open and mount', () => {
    expect(read('types/index.d.ts')).toContain('export { mount, open };');
  });
});

describe('checks', () => {
  it('refuses what breaks the rules', async () => {
    const { checkSize, checkInputs, checkHosts, checkTypes } = await import(checksModule);
    expect(checkSize('a.js', 'abc'.repeat(3), 10)).toHaveLength(1);
    expect(checkSize('a.js', 'abc', 100)).toEqual([]);
    const inputs = ['src/a.ts', '../embed-protocol/src/b.ts', '../../node_modules/zod/index.js', '../other/c.ts'];
    expect(checkInputs('a.js', inputs, '/r/web-embed', ['/r/web-embed', '/r/embed-protocol'])).toHaveLength(2);
    expect(checkHosts('a.js', 'u="https://snap4.id";e="snap4id:close"', ['https://snap4.id'])).toEqual([]);
    for (const code of ['"https://cdn.example/x"', '"api.snap4.id"', '"//cdn.snap4id-x.example.com"'])
      expect(checkHosts('a.js', code, ['https://snap4.id']), code).toHaveLength(1);
    expect(checkHosts('a.js', '"https://snap4.id"', [])).toHaveLength(1);
    expect(checkTypes('a.d.ts', "import { CSSProperties } from 'react';\nimport x from './index.js';")).toEqual([]);
    expect(checkTypes('a.d.ts', "import { z } from 'zod';")).not.toEqual([]);
    expect(checkTypes('a.d.ts', 'type A = import("@snap4id-sdk/embed-protocol").B;')).toHaveLength(1);
  });
});
