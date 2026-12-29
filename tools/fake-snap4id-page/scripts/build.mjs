/**
 * Builds what the server serves: the page (`dist/page.js`) and the website script (`dist/v1.js`, served at
 * `/web-embed/v1.js`). The script is made by the web-embed package's own build, so it is what a partner would get.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (url) => fileURLToPath(new URL(url, import.meta.url));
const webEmbed = import.meta.resolve('@snap4id-sdk/web-embed');

await build({
  entryPoints: [path('../src/page/main.ts')],
  bundle: true,
  target: 'es2020',
  format: 'esm',
  outfile: path('../dist/page.js'),
  logLevel: 'info',
});
// The package's main entry is one folder (`src/`) or two (`dist/esm/`) below its root.
const root = ['../', '../../']
  .map((up) => new URL(up, webEmbed))
  .find((dir) => existsSync(new URL('package.json', dir)));
// Into a folder of ours: the package's own `dist/` belongs to whoever builds the package.
const out = path('../dist/web-embed');
execFileSync(process.execPath, [fileURLToPath(new URL('scripts/build.mjs', root)), '--out', out], { stdio: 'inherit' });
copyFileSync(`${out}/browser/v1.js`, path('../dist/v1.js'));
