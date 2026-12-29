// Builds the script (`browser/v1.js`), the npm entries (`esm/`, `cjs/`, `types/`) and checks them; a failed check
// fails the build. Usage: node scripts/build.mjs [--version <v>] [--out <dir>]
import { build as esbuild } from 'esbuild';
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup } from 'rollup';
import { dts } from 'rollup-plugin-dts';
import { checkHosts, checkInputs, checkSize, checkTypes, gzipSize, SIZE_LIMITS } from './checks.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The protocol code is bundled in; it is the only code that may come from outside this package. */
const protocol = resolve(root, '../embed-protocol');

/** The React entry uses the npm entry beside it, so that a page has one of each: one modal, one memory of jobs. */
const npmEntry = {
  name: 'npm-entry',
  setup(build) {
    build.onResolve({ filter: /^\.\.\/index$/ }, () => ({ path: './index.js', external: true }));
  },
};

const npmEntries = [
  { name: 'index', source: 'src/index.ts', options: {} },
  {
    name: 'react',
    source: 'src/react/index.tsx',
    options: { external: ['react', 'react/jsx-runtime'], plugins: [npmEntry], jsx: 'automatic' },
  },
];

async function bundle(version, outfile, source, options) {
  const result = await esbuild({
    absWorkingDir: root,
    entryPoints: [source],
    outfile,
    bundle: true,
    minify: true,
    target: 'es2020',
    platform: 'browser',
    charset: 'utf8',
    legalComments: 'none',
    metafile: true,
    define: { __WEB_EMBED_VERSION__: JSON.stringify(version) },
    logLevel: 'warning',
    ...options,
  });
  return { code: readFileSync(outfile, 'utf8'), inputs: Object.keys(result.metafile.inputs) };
}

async function types(name, source, outfile) {
  const bundled = await rollup({
    input: join(root, source),
    external: (id) => id === 'react' || (name === 'react' && id === '../index'),
    // The tsconfig: without it the plugin resolves like Node 10, which doesn't see the protocol package's `exports`.
    plugins: [
      dts({ includeExternal: ['@snap4id-sdk/embed-protocol'], tsconfig: join(root, 'tsconfig.json') }),
    ],
    onwarn: (warning) => {
      throw new Error(warning.message);
    },
  });
  await bundled.write({ file: outfile, format: 'es', paths: { [join(root, 'src/index')]: './index.js' } });
  await bundled.close();
  let code = readFileSync(outfile, 'utf8').replace(/(['"])(?:\.\.?\/)+index\1/g, "'./index.js'");
  // A directive is not allowed in a declaration file.
  code = code.replace(/^['"]use client['"];\n/m, '');
  writeFileSync(outfile, code);
  return code;
}

export async function build({ version, outDir }) {
  const out = resolve(outDir);
  for (const dir of ['browser', 'esm', 'cjs', 'types']) rmSync(join(out, dir), { recursive: true, force: true });
  const problems = [];
  const sizes = {};
  const roots = [root, protocol];

  const script = await bundle(version, join(out, 'browser/v1.js'), 'src/browser.ts', { format: 'iife' });
  sizes.script = gzipSize(script.code);
  problems.push(
    ...checkSize('browser/v1.js', script.code, SIZE_LIMITS.script),
    ...checkInputs('browser/v1.js', script.inputs, root, roots),
    ...checkHosts('browser/v1.js', script.code, []),
  );

  for (const format of ['esm', 'cjs']) {
    for (const { name, source, options } of npmEntries) {
      const file = `${format}/${name}.js`;
      const { code, inputs } = await bundle(version, join(out, file), source, { ...options, format });
      // The React limit is for what bundlers take, the ESM file; CommonJS carries esbuild's interop helpers on top.
      if (file === 'esm/react.js') sizes.react = gzipSize(code);
      problems.push(
        ...checkInputs(file, inputs, root, roots),
        ...checkHosts(file, code, ['https://snap4.id']),
        ...(file === 'esm/react.js' ? checkSize(file, code, SIZE_LIMITS.react) : []),
      );
    }
  }
  writeFileSync(join(out, 'esm/package.json'), '{"type":"module"}\n');
  writeFileSync(join(out, 'cjs/package.json'), '{"type":"commonjs"}\n');

  for (const { name, source } of npmEntries) {
    const file = `types/${name}.d.ts`;
    problems.push(...checkTypes(file, await types(name, source, join(out, file))));
    // Read as CommonJS by those who `require` the package.
    copyFileSync(join(out, file), join(out, `cjs/${name}.d.ts`));
  }

  if (problems.length) throw new Error(`web-embed build:\n  ${problems.join('\n  ')}`);
  return sizes;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const option = (name, fallback) => {
    const at = process.argv.indexOf(name);
    return at >= 0 ? process.argv[at + 1] : fallback;
  };
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const sizes = await build({
    version: option('--version', version),
    outDir: option('--out', join(root, 'dist')),
  });
  console.log(`built: v1.js ${sizes.script} bytes gzip, react.js ${sizes.react} bytes gzip`);
}
