/**
 * The HTTP surface: a 20-line router on `node:http`. Put your framework and your user
 * authentication here; the handlers below take plain values, so they translate to Express, Fastify or a serverless
 * function directly. Mind the raw body for the webhook: parse it only after verification.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Deps, Reply } from './context';
import { handlePurchase } from './purchases';
import { handleWebhook } from './webhook';

const MAX_BODY_BYTES = 256 * 1024;
const PATHS = ['/purchases', '/webhooks/snap4id', '/health'];

class TooLarge extends Error {}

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

async function dispatch(deps: Deps, request: IncomingMessage, path: string): Promise<Reply> {
  try {
    switch (`${request.method} ${path}`) {
      case 'POST /purchases':
        return await handlePurchase(deps, (await readBody(request)).toString('utf8'));
      case 'POST /webhooks/snap4id':
        return await handleWebhook(deps, request.headers, await readBody(request));
      case 'GET /health':
        return { status: 200, body: { ok: true, partnerId: deps.partnerId } };
    }
  } catch (error) {
    if (error instanceof TooLarge) return { status: 413, body: { error: 'too_large' } };
    deps.log('error', 'request failed', { path, reason: (error as Error).name });
    return { status: 500, body: { error: 'internal_error' } };
  }
  return PATHS.includes(path)
    ? { status: 405, body: { error: 'method_not_allowed' } }
    : { status: 404, body: { error: 'not_found' } };
}

export type RunningServer = Awaited<ReturnType<typeof startServer>>;

export async function startServer(deps: Deps, options: { port: number; host: string }) {
  const server: Server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    void dispatch(deps, request, path).then(({ status, body, jobId, transactionId, requestId }) => {
      deps.log('info', 'request', { method: request.method, path, status, jobId, transactionId, requestId });
      response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
      response.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, resolve);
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
