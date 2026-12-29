/**
 * What the tests run against, one set per Playwright worker, all over HTTPS with a certificate made at start:
 *
 * - Snap4ID: the fake page on `https://localhost:…`, with its own jobs and fault queue;
 * - the portal on `https://127.0.0.1:…`, another site: a TLS proxy in front of the real `src/main.ts`, started afresh
 *   for every test. The proxy also serves the few pages of `pages.ts` that the portal has no reason to have;
 * - a second site, `https://localhost:…`, that Snap4ID does not list: the hostile one.
 */
import { build } from 'esbuild';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer, request as secureRequest, type Server } from 'node:https';
import { createServer as createSocket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testPage } from './pages';

export const FAKE_PAGE_DIR = fileURLToPath(new URL('../../../tools/fake-snap4id-page', import.meta.url));
const PORTAL_DIR = fileURLToPath(new URL('..', import.meta.url));
const START_TIMEOUT_MS = 20_000;

export type Payment = 'partner' | 'snap4id';

export interface Job {
  jobId: string;
  status: string;
}

export interface PortalFile {
  grants: Record<string, { state: { status: string; jobId?: string | null } }[]>;
  webhooks: Record<string, { jobId: string; payment: Payment }>;
  jobs: Record<string, { userId?: string; files: string[] }>;
}

export interface Stack {
  snap4id: string;
  portal: string;
  hostile: string;
  /** A new portal with empty data, and a Snap4ID without jobs or queued faults. */
  reset(env?: Record<string, string>): Promise<void>;
  /** Every job Snap4ID has. */
  jobs(): Job[];
  portalData(): PortalFile;
  /** Queues faults for the next signed unlock calls of the portal's backend. */
  faults(faults: object[]): Promise<void>;
  stop(): Promise<void>;
}

async function freePort(): Promise<number> {
  const socket = createSocket();
  await new Promise<void>((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const { port } = socket.address() as AddressInfo;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

/** A self-signed certificate for this run; the key never leaves the temporary folder. */
function makeCertificate(dir: string): { cert: string; key: string } {
  const [cert, key] = [join(dir, 'cert.pem'), join(dir, 'key.pem')];
  const names = 'subjectAltName=DNS:localhost,IP:127.0.0.1';
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-addext', names].concat([
      '-keyout',
      key,
      '-out',
      cert,
    ]),
    { stdio: 'pipe' },
  );
  return { cert, key };
}

/** Runs a TypeScript server and waits until it prints `ready`. */
async function start(cwd: string, entry: string, env: Record<string, string>, ready: RegExp): Promise<ChildProcess> {
  const child = spawn(process.execPath, ['--import', 'tsx', entry], { cwd, env: { ...process.env, ...env } });
  let output = '';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${entry} did not start:\n${output}`)), START_TIMEOUT_MS);
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (!ready.test(output)) return;
      clearTimeout(timer);
      resolve();
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${entry} exited with ${code}:\n${output}`));
    });
  });
  return child;
}

async function kill(child: ChildProcess | undefined): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((resolve) => child.once('exit', resolve));
  child.kill();
  await gone;
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

function forward(port: number, request: IncomingMessage, response: ServerResponse): void {
  const upstream = httpRequest(
    // A new connection each time: the portal behind is restarted between tests.
    { agent: false, host: '127.0.0.1', port, path: request.url, method: request.method, headers: request.headers },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    },
  );
  upstream.on('error', () => response.destroy());
  request.pipe(upstream);
}

async function bundleReactHarness(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./react-harness.tsx', import.meta.url))],
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
  });
  return outputFiles[0]!.text;
}

export async function startStack(): Promise<Stack> {
  const reactHarness = await bundleReactHarness();
  const dir = mkdtempSync(join(tmpdir(), 'portal-e2e-'));
  const { cert, key } = makeCertificate(dir);
  const tls = { cert: readFileSync(cert), key: readFileSync(key) };
  const portalPort = await freePort();
  const snapPort = await freePort();
  const snap4id = `https://localhost:${snapPort}`;
  let portal = '';

  const page = (request: IncomingMessage, response: ServerResponse, origins: { snap4id: string; portal: string }) => {
    const found = testPage(new URL(request.url ?? '/', 'https://localhost').pathname, origins, reactHarness);
    if (!found) return false;
    response.writeHead(200, found.headers);
    response.end(found.body);
    return true;
  };
  const proxy = createServer(tls, (request, response) => {
    if (!page(request, response, { snap4id, portal })) forward(portalPort, request, response);
  });
  const other = createServer(tls, (request, response) => {
    if (!page(request, response, { snap4id, portal })) response.writeHead(404).end();
  });
  portal = `https://127.0.0.1:${await listen(proxy)}`;
  const hostile = `https://localhost:${await listen(other)}`;

  const common = {
    SNAP4ID_LOCAL_DIR: join(dir, 'snap4id'),
    SNAP4ID_EMBED_TEST_KEYS_DIR: join(dir, 'keys'),
    NODE_EXTRA_CA_CERTS: cert,
  };
  const fake = await start(
    FAKE_PAGE_DIR,
    'src/server/main.ts',
    {
      ...common,
      FAKE_SNAP4ID_PORT: String(snapPort),
      FAKE_SNAP4ID_TLS_CERT: cert,
      FAKE_SNAP4ID_TLS_KEY: key,
      FAKE_SNAP4ID_WEB_ORIGINS: portal,
      FAKE_SNAP4ID_WEBHOOK_URL: `http://127.0.0.1:${portalPort}/webhooks/snap4id`,
    },
    /website script:/,
  );

  let child: ChildProcess | undefined;
  let run = 0;
  let dataDir = '';

  /** The fake page's test endpoints, from Node: its certificate is not one Node trusts by itself. */
  const post = (path: string, body: unknown) =>
    new Promise<void>((resolve, reject) => {
      const options = { method: 'POST', ca: tls.cert, headers: { 'content-type': 'application/json' } };
      const request = secureRequest(`${snap4id}${path}`, options, (response) => {
        response.resume();
        if (response.statusCode === 200) resolve();
        else reject(new Error(`${path} answered ${response.statusCode}`));
      });
      request.on('error', reject);
      request.end(JSON.stringify(body));
    });

  return {
    snap4id,
    portal,
    hostile,
    async reset(env = {}) {
      await kill(child);
      await post('/test/reset', {});
      dataDir = join(dir, `portal-${++run}`);
      child = await start(
        PORTAL_DIR,
        'src/main.ts',
        {
          ...common,
          PORT: String(portalPort),
          PORTAL_ORIGIN: portal,
          SNAP4ID_ORIGIN: snap4id,
          DATA_DIR: dataDir,
          ...env,
        },
        /: open /,
      );
    },
    jobs() {
      const file = join(common.SNAP4ID_LOCAL_DIR, 'fake-snap4id', 'jobs.json');
      return (JSON.parse(readFileSync(file, 'utf8')) as { jobs: Job[] }).jobs;
    },
    portalData: () => JSON.parse(readFileSync(join(dataDir, 'state.json'), 'utf8')) as PortalFile,
    faults: (faults) => post('/test/faults', { faults }),
    async stop() {
      await kill(child);
      await kill(fake);
      for (const server of [proxy, other]) {
        server.closeAllConnections();
        server.close();
      }
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}
