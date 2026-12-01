#!/usr/bin/env node
/**
 * Self-hosted purchase verifier: a plain `node:http` server around the library's `createReceiptHandler`, reading
 * the partner's configuration and unlock key from files. Copy this folder to run the verifier on your own Node 22 host.
 *
 *   PURCHASE_VERIFIER_PARTNERS_DIR   directory with <partner_id>.config.json and <partner_id>.key.json (required)
 *   PURCHASE_VERIFIER_API_BASE_URL   Snap4ID Partner API base URL (required)
 *   PURCHASE_VERIFIER_ALLOWED_ORIGINS  comma-separated Snap4ID page origins for CORS (required)
 *   PURCHASE_VERIFIER_APP_CHECK_PROJECT_ID  Snap4ID's project id; the default authentication verifies App Check tokens
 *                                    against it (needs `firebase-admin`; application default credentials)
 *   PURCHASE_VERIFIER_DEPLOYMENT     production (default) | test; test + PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS=true
 *                                    also accepts fake receipts
 *   PORT                             default 8080
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import {
  createFileConfigSource,
  createReceiptHandler,
  createUnlockClientFor,
  MAX_BODY_BYTES,
  withCache,
} from '@snap4id-sdk/purchase-verifier';

const required = (env, name) => {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
};

/** Default authentication: a valid Snap4ID App Check token in `X-Firebase-AppCheck`. */
async function appCheckAuthenticate(projectId) {
  const { applicationDefault, initializeApp } = await import('firebase-admin/app');
  const { getAppCheck } = await import('firebase-admin/app-check');
  const appCheck = getAppCheck(initializeApp({ credential: applicationDefault(), projectId }, 'purchase-verifier'));
  return async ({ headers }) => {
    const token = headers['x-firebase-appcheck'];
    if (!token) return { ok: false, code: 'app_check_failed', reason: 'missing_token' };
    try {
      await appCheck.verifyToken(token);
      return { ok: true };
    } catch (error) {
      // A token problem is the caller's; anything else (key set unreachable) is ours and retryable.
      const caller = ['app-check/invalid-argument', 'app-check/app-check-token-expired'].includes(error?.code);
      return { ok: false, code: caller ? 'app_check_failed' : 'internal_error', reason: 'app_check' };
    }
  };
}

/** Reads the body, keeping at most one byte more than the limit (the handler answers 413). */
async function readBody(req) {
  const chunks = [];
  let kept = 0;
  for await (const chunk of req) {
    if (kept > MAX_BODY_BYTES) continue;
    chunks.push(chunk.subarray(0, MAX_BODY_BYTES + 1 - kept));
    kept = Math.min(kept + chunk.length, MAX_BODY_BYTES + 1);
  }
  return Buffer.concat(chunks);
}

/**
 * Builds (does not start) the server. `options.authenticate` replaces the App Check default (your own hook);
 * `options.unlockClient` / `options.trustAnchors` are test seams.
 */
export async function createSelfHostedServer(env = process.env, options = {}) {
  const deployment = env.PURCHASE_VERIFIER_DEPLOYMENT?.trim() || 'production';
  if (!['production', 'test'].includes(deployment)) throw new Error('PURCHASE_VERIFIER_DEPLOYMENT: production | test');
  const projectId = env.PURCHASE_VERIFIER_APP_CHECK_PROJECT_ID?.trim();
  if (!options.authenticate && !projectId) {
    throw new Error('set PURCHASE_VERIFIER_APP_CHECK_PROJECT_ID or pass your own authenticate hook');
  }
  const handle = createReceiptHandler({
    cors: {
      allowedOrigins: required(env, 'PURCHASE_VERIFIER_ALLOWED_ORIGINS')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      previewSites: [],
    },
    policy: {
      deployment,
      acceptTestReceipts: deployment === 'test' && env.PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS === 'true',
    },
    authenticate: options.authenticate ?? (await appCheckAuthenticate(projectId)),
    configSource: withCache(createFileConfigSource(required(env, 'PURCHASE_VERIFIER_PARTNERS_DIR'))),
    unlockClientFor: createUnlockClientFor({
      baseUrl: required(env, 'PURCHASE_VERIFIER_API_BASE_URL'),
      ...options.unlockClient,
    }),
    logger: { log: (severity, message, fields) => console.log(JSON.stringify({ severity, message, ...fields })) },
    ...(options.trustAnchors ? { trustAnchors: options.trustAnchors } : {}),
  });
  return createServer(async (req, res) => {
    let out = {
      status: 500,
      headers: { 'content-type': 'application/json' },
      body: '{"error":{"code":"internal_error"}}',
    };
    try {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      out = await handle({ method: req.method ?? 'GET', path, headers: req.headers, body: await readBody(req) });
    } catch {
      // keep the 500 answer
    }
    res.writeHead(out.status, { ...out.headers, 'content-length': Buffer.byteLength(out.body) });
    res.end(out.body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await createSelfHostedServer();
  const port = Number(process.env.PORT) || 8080;
  server.listen(port, () =>
    console.log(JSON.stringify({ severity: 'INFO', message: 'purchase verifier listening', port })),
  );
}
