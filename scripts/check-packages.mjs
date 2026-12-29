// Published-package checks, run after `npm run build:packages` (packs the built dist/; prepack is skipped):
// 1. publint on every published package, arethetypeswrong on the Node ones;
// 2. `npm pack` each package, install the tarballs into an empty project (dependencies from the registry), and import
//    every entry point of the Node packages from plain Node, as ESM and as CommonJS: what a partner gets from npm.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const PACKAGES = ['app-embed', 'embed-protocol', 'partner-api', 'purchase-verifier', 'web-embed'];
// `web-embed` too: a website's server renders pages that import it, so an import in Node must work.
const NODE_PACKAGES = ['embed-protocol', 'partner-api', 'purchase-verifier', 'web-embed'];
// Loaded by a script tag, never imported.
const BROWSER_ONLY = './browser/';
// One call per entry point that runs dependency code loaded lazily (an import alone would not reach it).
const CALLS = {
  '@snap4id-sdk/partner-api/contract': "if (m.validateRequest('unlockJob', {}).ok !== false) process.exit(1);",
  '@snap4id-sdk/embed-protocol': "if (typeof m.createHostToWeb !== 'function') process.exit(1);",
};
const dirOf = (name) => join(root, 'packages', 'typescript', name);
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] }).toString();
const bin = (name) => join(root, 'node_modules', '.bin', name);

let failed = false;
for (const name of PACKAGES) {
  try {
    run(bin('publint'), ['--strict', dirOf(name)], root);
    console.log(`publint ok: ${name}`);
  } catch {
    console.error(`publint FAILED: ${name}`);
    failed = true;
  }
}

const work = mkdtempSync(join(tmpdir(), 'snap4id-sdk-packages-'));
try {
  const tarballs = PACKAGES.map((name) => {
    const out = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work], dirOf(name)));
    return join(work, out[0].filename);
  });
  for (const name of NODE_PACKAGES) {
    const { exports } = JSON.parse(readFileSync(join(dirOf(name), 'package.json'), 'utf8'));
    const scripts = Object.keys(exports).filter((key) => key.startsWith(BROWSER_ONLY));
    const untyped = scripts.length ? ['--exclude-entrypoints', ...scripts.map((key) => key.slice(2))] : [];
    try {
      run(
        bin('attw'),
        ['--profile', 'node16', '--format', 'ascii', tarballs[PACKAGES.indexOf(name)], ...untyped],
        root,
      );
      console.log(`attw ok: ${name}`);
    } catch (error) {
      console.error(`attw FAILED: ${name}\n${error.stdout ?? ''}`);
      failed = true;
    }
  }
  const project = join(work, 'project');
  run('mkdir', ['-p', project], work);
  writeFileSync(join(project, 'package.json'), '{"name":"smoke","private":true}\n');
  const nodeTarballs = NODE_PACKAGES.map((name) => tarballs[PACKAGES.indexOf(name)]);
  run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', 'react', ...nodeTarballs], project);
  for (const name of NODE_PACKAGES) {
    const pkg = JSON.parse(readFileSync(join(dirOf(name), 'package.json'), 'utf8'));
    const entries = Object.keys(pkg.exports).filter(
      (key) => !key.includes('*') && !key.endsWith('package.json') && !key.startsWith(BROWSER_ONLY),
    );
    for (const entry of entries) {
      const specifier = entry === '.' ? pkg.name : `${pkg.name}/${entry.slice(2)}`;
      const call = `if (!Object.keys(m).length) process.exit(1); ${CALLS[specifier] ?? ''}`;
      for (const [mode, code] of [
        ['esm', `const m = await import(${JSON.stringify(specifier)}); ${call}`],
        ['cjs', `const m = require(${JSON.stringify(specifier)}); ${call}`],
      ]) {
        try {
          run(
            process.execPath,
            [mode === 'esm' ? '--input-type=module' : '--input-type=commonjs', '-e', code],
            project,
          );
          console.log(`import ok (${mode}): ${specifier}`);
        } catch {
          console.error(`import FAILED (${mode}): ${specifier}`);
          failed = true;
        }
      }
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
