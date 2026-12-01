// Dual ESM/CJS + declarations build with tsc. Sources use extensionless relative imports (Bundler
// resolution), so the ESM output and the declarations get explicit `.js` extensions rewritten afterwards.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const run = (...args) =>
  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.build.json', ...args], { cwd: root, stdio: 'inherit' });

rmSync(dist, { recursive: true, force: true });
run('--outDir', 'dist/esm');
run('--outDir', 'dist/cjs', '--module', 'commonjs', '--moduleResolution', 'bundler');
run('--outDir', 'dist/types', '--declaration', '--emitDeclarationOnly');
// The CommonJS entry points get their own declarations next to them (read as CommonJS, like the code).
run('--outDir', 'dist/cjs', '--declaration', '--emitDeclarationOnly');
writeFileSync(join(dist, 'cjs', 'package.json'), '{"type":"commonjs"}\n');

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

function addExtensions(dir, ext) {
  const re = /((?:from|import)\s*\(?\s*)(['"])(\.{1,2}\/[^'"]*)\2/g;
  for (const file of walk(dir)) {
    if (!file.endsWith(ext)) continue;
    const src = readFileSync(file, 'utf8');
    const out = src.replace(re, (m, pre, q, spec) => {
      if (/\.[cm]?[jt]s$|\.json$/.test(spec)) return m;
      const base = resolve(dirname(file), spec);
      if (existsSync(base + ext)) return `${pre}${q}${spec}.js${q}`;
      if (existsSync(join(base, 'index' + ext))) return `${pre}${q}${spec}/index.js${q}`;
      throw new Error(`cannot resolve ${spec} from ${file}`);
    });
    if (out !== src) writeFileSync(file, out);
  }
}
addExtensions(join(dist, 'esm'), '.js');
addExtensions(join(dist, 'types'), '.d.ts');
addExtensions(join(dist, 'cjs'), '.d.ts');
mkdirSync(join(dist, 'esm'), { recursive: true });
writeFileSync(join(dist, 'esm', 'package.json'), '{"type":"module"}\n');
console.log('built', dist);
