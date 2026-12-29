/**
 * Two origins for the browser tests: the portal on 127.0.0.1:3140 and a stand-in for Snap4ID on localhost:3141, which
 * serves `v1.js` (built from `src/browser.ts` with the fake session) and the page in the iframe.
 */
import { build, type BuildOptions } from 'esbuild';
import { createServer, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

const PORTAL_PORT = 3140;
const SNAP_PORT = 3141;
const SNAP = `http://localhost:${SNAP_PORT}`;

const options = {
  entryPoints: [fileURLToPath(new URL('../../src/browser.ts', import.meta.url))],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  write: false,
} satisfies BuildOptions & { write: false };
const bundle = await build({
  ...options,
  plugins: [
    {
      name: 'fake-session',
      setup: (b) => {
        b.onResolve({ filter: /^\.\/default-entry$/ }, () => ({
          path: fileURLToPath(new URL('./fake-session.ts', import.meta.url)),
        }));
      },
    },
  ],
});
const script = bundle.outputFiles[0]!.text;
/** With the real session, `?real`. Its page never answers. */
const realScript = (await build(options)).outputFiles[0]!.text;

/** The iframe's page: tall, so that a size that followed the content would show. */
const inner = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;background:#1e293b;color:#e2e8f0;font:16px system-ui}
main{padding:16px;min-height:2000px}input{font-size:16px;padding:8px;width:80%}
.photo{width:200px;height:260px;margin:24px auto;border:2px dashed #64748b;border-radius:12px}</style></head>
<body><main><h3>Snap4ID page (stand-in)</h3><div class="photo"></div><input placeholder="email"></main>
<script>parent.postMessage('loaded', '*')</script></body></html>`;

const HOSTILE = `
*{margin:0!important;box-sizing:content-box!important;letter-spacing:3px;text-transform:uppercase}
html{overflow-y:scroll!important;scroll-behavior:smooth;font-size:62.5%}
body{transform:translateZ(0);position:relative;min-height:3000px}
div{transform:scale(1);z-index:1!important}
body>div:not(.filler){display:none!important;visibility:hidden}
header{position:fixed;top:0;left:0;width:100%;height:60px;background:#dc2626;z-index:2147483647}
dialog{display:none!important;width:100px!important}
h2,main,header button{display:none!important}
iframe{max-width:50px}
.wrap{transform:translateX(10px);overflow:hidden;height:200px}`;

const PAGES: Record<string, string> = {
  basic: `<div data-snap4id="demo-school" data-unlock-url="/unlock"></div>`,
  hostile: `<header>Portal header</header><div class="filler" style="height:100px"></div>
<div class="wrap filler"><div data-snap4id="demo-school"></div></div><a href="#x" class="filler">link</a>`,
  inline: `<h1>Portal</h1><div data-snap4id="demo-school" data-display="inline"></div><p>After</p>`,
  several: `<div id="a" data-snap4id="school-a"></div><div id="b" data-snap4id="school-b" data-display="inline"></div>
<form action="/submitted"><button id="c" data-snap4id="school-c" data-job-id="eu-1">Own button</button></form>
<div id="d" data-snap4id="school-d" data-label="Photo for licence"></div><div id="later"></div>`,
  broken: `<div data-snap4id=""></div><div data-snap4id="x" data-display="popup"></div>
<button data-snap4id="x" data-display="inline">b</button><div data-snap4id="bad" data-unlock-url="ftp://x/y"></div>`,
  empty: `<div id="later"></div>`,
  // As a page cache of Turbo or htmx puts it back: with a copy of what the script had added.
  cached: `<div id="a" data-snap4id="school-a"><p>Portal text</p><button class="mine">Portal button</button></div>
<div id="b" data-snap4id="school-b" data-display="inline"><iframe title="Portal frame" src="about:blank"></iframe></div>`,
  named: `<div id="Snap4ID"><div data-snap4id="demo-school"></div></div>`,
  // User content that shadows `document.currentScript`. The script tag comes after it, so it is always parsed first.
  shadowed: `<img name="currentScript" src="http://127.0.0.1:${PORTAL_PORT}/evil.png">
<script src="${SNAP}/web-embed/v1.js"></script><div data-snap4id="demo-school" data-display="inline"></div>`,
};

function page(res: ServerResponse, url: URL) {
  const name = url.searchParams.get('page') ?? 'basic';
  const lang = url.searchParams.get('lang') ?? 'en';
  const csp = url.searchParams.get('csp');
  const headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' };
  // The partner's lines of the contract (§11) on top of a policy that allows nothing inline.
  if (csp) {
    headers['content-security-policy'] =
      `default-src '${csp === 'none' ? 'none' : 'self'}'; script-src ${SNAP}; frame-src ${SNAP}; style-src 'self'`;
    headers['permissions-policy'] = `camera=(self "${SNAP}"), payment=(self "${SNAP}" "https://js.stripe.com")`;
  }
  const style = name === 'hostile' ? `<style>${HOSTILE}</style>` : '';
  const tag =
    name === 'shadowed'
      ? ''
      : `<script src="${SNAP}/web-embed/v1.js${url.searchParams.has('real') ? '?real' : ''}" async></script>`;
  res.writeHead(200, headers);
  res.end(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">${style}${tag}</head>
<body>${PAGES[name]}</body></html>`);
}

createServer((req, res) => page(res, new URL(req.url!, 'http://portal'))).listen(PORTAL_PORT, '127.0.0.1');
createServer((req, res) => {
  if (req.url?.startsWith('/web-embed/v1.js')) {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(req.url.endsWith('?real') ? realScript : script);
  } else {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(inner);
  }
}).listen(SNAP_PORT, 'localhost');
