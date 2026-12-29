/**
 * The HTTP surface on `node:http`: routes, a one-click demo login and the security headers. Put your framework and your
 * real user authentication here.
 */
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { PortalConfig } from './config';
import type { Deps, Reply } from './context';
import { loginPage, officePage, photoStatus, studentPage, VIEWS, type View } from './pages';
import { findStudent, type Student } from './students';
import { newGrant } from './state';
import { approve, handleJob, handleUnlock } from './unlock';
import { handleWebhook } from './webhook';

const MAX_BODY_BYTES = 64 * 1024;
const ASSETS: Record<string, string> = {
  '/portal.css': 'text/css; charset=utf-8',
  '/student.js': 'text/javascript; charset=utf-8',
  '/own-window.js': 'text/javascript; charset=utf-8',
  '/events.js': 'text/javascript; charset=utf-8',
};
const FILE_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };

class TooLarge extends Error {}

/** `react-view.tsx` as one script, built when first asked for. */
async function bundleReactView(): Promise<string> {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./react-view.tsx', import.meta.url))],
    bundle: true,
    minify: true,
    format: 'esm',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
  });
  return outputFiles[0]!.text;
}

/**
 * What a portal with a strict policy sends to embed Snap4ID: the script, the iframe, and camera and payment permission
 * for the Snap4ID origin. Nothing inline.
 */
export function securityHeaders({ snap4idOrigin, payment }: PortalConfig): Record<string, string> {
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${snap4idOrigin}`,
    `frame-src ${snap4idOrigin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  // Only when students pay in the window: Apple Pay and Google Pay, through Stripe.
  const paymentPolicy = payment === 'snap4id' ? `, payment=(self "${snap4idOrigin}" "https://js.stripe.com")` : '';
  return {
    'content-security-policy': csp.join('; '),
    'permissions-policy': `camera=(self "${snap4idOrigin}")${paymentPolicy}`,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  };
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new TooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function startServer(deps: Deps) {
  const { config } = deps;
  // Demo sessions, in memory: a restart logs everyone out. Cookies ignore ports, so the name carries it.
  const sessions = new Map<string, string>();
  const cookieName = `portal_sid_${config.port}`;
  const secure = config.portalOrigin.startsWith('https:') ? '; Secure' : '';
  const sessionId = (request: IncomingMessage): string =>
    new RegExp(`(?:^|;\\s*)${cookieName}=([\\w-]+)`).exec(request.headers.cookie ?? '')?.[1] ?? '';

  let reactView: Promise<string> | undefined;

  const send = (response: ServerResponse, status: number, type: string, body: string | Buffer, extra = {}) => {
    response.writeHead(status, { ...securityHeaders(config), 'content-type': type, ...extra });
    response.end(body);
  };
  const json = (response: ServerResponse, { status, body }: Reply) =>
    send(response, status, 'application/json', JSON.stringify(body));
  const html = (response: ServerResponse, body: string) => send(response, 200, 'text/html; charset=utf-8', body);
  const redirect = (response: ServerResponse, location: string, extra = {}) =>
    send(response, 303, 'text/plain', '', { location, ...extra });

  /** The login and office forms. A form posted from another site carries that site's `Origin`. */
  async function handleForm(path: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.headers.origin !== config.portalOrigin) return json(response, { status: 403, body: {} });
    const form = new URLSearchParams((await readBody(request)).toString('utf8'));
    const student = findStudent(form.get('student') ?? '');
    switch (path) {
      case '/login': {
        if (!student) return redirect(response, '/');
        const id = randomBytes(18).toString('base64url');
        sessions.set(id, student.id);
        const cookie = `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax${secure}`;
        return redirect(response, '/student', { 'set-cookie': cookie });
      }
      case '/logout':
        sessions.delete(sessionId(request));
        return redirect(response, '/');
      case '/office/approve':
        await approve(deps, form.get('job') ?? '');
        return redirect(response, '/office');
      case '/office/grant':
        // The school sells one more photo.
        if (student) await deps.state.update((data) => void (data.grants[student.id] ??= []).push(newGrant()));
        return redirect(response, '/office');
      default:
        return json(response, { status: 404, body: { error: 'not_found' } });
    }
  }

  async function file(response: ServerResponse, student: Student | undefined, jobId: string, name: string) {
    const job = deps.state.data.jobs[jobId];
    if (!student || job?.userId !== student.id || !job.files.includes(name)) {
      return json(response, { status: 404, body: { error: 'not_found' } });
    }
    const type = FILE_TYPES[name.split('.').pop() ?? ''] ?? 'application/octet-stream';
    send(response, 200, type, await readFile(join(config.dataDir, 'files', jobId, name)));
  }

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const student = findStudent(sessions.get(sessionId(request)));

    if (request.method === 'POST') {
      switch (path) {
        case '/api/photo/unlock':
          return json(
            response,
            await handleUnlock(deps, student, request.headers, (await readBody(request)).toString('utf8')),
          );
        case '/api/photo/jobs':
          return json(
            response,
            await handleJob(deps, student, request.headers, (await readBody(request)).toString('utf8')),
          );
        case '/webhooks/snap4id':
          return json(response, await handleWebhook(deps, request.headers, await readBody(request)));
        default:
          return handleForm(path, request, response);
      }
    }
    if (request.method !== 'GET') return json(response, { status: 405, body: { error: 'method_not_allowed' } });

    const asset = ASSETS[path];
    if (asset) return send(response, 200, asset, await readFile(new URL(`../public${path}`, import.meta.url)));
    if (path === '/react-view.js') {
      return send(response, 200, 'text/javascript; charset=utf-8', await (reactView ??= bundleReactView()));
    }
    const [, jobId, name] = /^\/files\/([\w-]+)\/([\w.-]+)$/.exec(path) ?? [];
    if (jobId && name) return file(response, student, jobId, name);
    switch (path) {
      case '/':
        return html(response, loginPage(config));
      case '/office':
        return html(response, officePage(deps.state.data));
      case '/student':
      case '/student/photo': {
        if (!student) return redirect(response, '/');
        if (path === '/student/photo') return html(response, photoStatus(config, deps.state.data, student));
        const asked = url.searchParams.get('view') as View;
        const view = VIEWS.includes(asked) ? asked : VIEWS[0];
        return html(response, studentPage(config, deps.state.data, student, view));
      }
      default:
        return json(response, { status: 404, body: { error: 'not_found' } });
    }
  }

  const server = createServer((request, response) => {
    route(request, response).catch((error: Error) => {
      if (error instanceof TooLarge) return json(response, { status: 413, body: { error: 'too_large' } });
      deps.log('request failed', { path: request.url?.split('?')[0], reason: error.name });
      if (!response.headersSent) json(response, { status: 500, body: { error: 'internal_error' } });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
