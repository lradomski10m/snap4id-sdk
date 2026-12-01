import { ensureTestKeys, localDir, testKeysDir } from '@snap4id-sdk/embed-protocol/node';
import { createServer } from './app';
import { DEFAULT_PARTNERS, type PartnerTable } from './partners';
import { DEFAULT_ALLOWED_ENVIRONMENTS } from './unlock';

const DEFAULT_PORT = 8090;
const port = Number(process.env.FAKE_SNAP4ID_PORT ?? DEFAULT_PORT);
// FAKE_SNAP4ID_HOST=0.0.0.0 makes the page reachable from a real phone on the same network.
const host = process.env.FAKE_SNAP4ID_HOST;
// Comma-separated unlock environments, default `production,sandbox,xcode,test`.
const allowedEnvironments = (process.env.FAKE_SNAP4ID_ALLOWED_ENVIRONMENTS ?? DEFAULT_ALLOWED_ENVIRONMENTS.join(','))
  .split(',')
  .map((env) => env.trim())
  .filter(Boolean);

// FAKE_SNAP4ID_WEBHOOK_URL: where the backend-mode partner (`test-backend`) receives `job.paid`; unset ⇒ none.
const webhookUrl = process.env.FAKE_SNAP4ID_WEBHOOK_URL;
const partners: PartnerTable = webhookUrl
  ? {
      ...DEFAULT_PARTNERS,
      'test-backend': { ...DEFAULT_PARTNERS['test-backend']!, webhookUrl },
    }
  : DEFAULT_PARTNERS;

const keys = ensureTestKeys(testKeysDir());
const app = createServer({
  port,
  ...(host ? { host } : {}),
  localDir: localDir(),
  testKeys: {
    partner: keys.partner,
    verifier: keys.verifier,
    webhook: {
      keyId: keys.webhook.active,
      privateKeyPem: keys.webhook.privateKeyPem,
      publicKeyPem: keys.webhook.publicKeyPem,
    },
  },
  partners,
  allowedEnvironments,
});
const { url } = await app.listen();
console.log(`fake Snap4ID page: ${url}/embed/test-verifier (state in ${localDir()}/fake-snap4id, keys in ${keys.dir})`);
console.log(`unlock environments: ${allowedEnvironments.join(', ')}`);
