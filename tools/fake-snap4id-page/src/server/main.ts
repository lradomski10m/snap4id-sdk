import { readFileSync } from 'node:fs';
import { ensureTestKeys, localDir, testKeysDir } from '@snap4id-sdk/embed-protocol/node';
import { createServer } from './app';
import { DEFAULT_WEB_ORIGINS, defaultPartners, parseWebOrigins, type PartnerTable } from './partners';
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

// FAKE_SNAP4ID_WEB_ORIGINS: comma-separated sites that may embed the web test partners, replacing the default list.
const webOrigins = process.env.FAKE_SNAP4ID_WEB_ORIGINS
  ? parseWebOrigins(process.env.FAKE_SNAP4ID_WEB_ORIGINS)
  : DEFAULT_WEB_ORIGINS;

// FAKE_SNAP4ID_WEBHOOK_URL: where `test-backend` and the web partners receive `job.paid`; unset ⇒ none.
const webhookUrl = process.env.FAKE_SNAP4ID_WEBHOOK_URL;
const table = defaultPartners(webOrigins);
const partners: PartnerTable = webhookUrl
  ? Object.fromEntries(
      Object.entries(table).map(([id, partner]) => [
        id,
        id === 'test-backend' || partner.web ? { ...partner, webhookUrl } : partner,
      ]),
    )
  : table;

// FAKE_SNAP4ID_TLS_CERT and FAKE_SNAP4ID_TLS_KEY (PEM files): serve HTTPS.
const cert = process.env.FAKE_SNAP4ID_TLS_CERT;
const key = process.env.FAKE_SNAP4ID_TLS_KEY;
if (!cert !== !key) throw new Error('set both FAKE_SNAP4ID_TLS_CERT and FAKE_SNAP4ID_TLS_KEY, or neither');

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
  ...(cert && key ? { tls: { cert: readFileSync(cert, 'utf8'), key: readFileSync(key, 'utf8') } } : {}),
});
const { url } = await app.listen();
console.log(`fake Snap4ID page: ${url}/embed/test-verifier (state in ${localDir()}/fake-snap4id, keys in ${keys.dir})`);
console.log(`website script: ${url}/web-embed/v1.js, for sites ${webOrigins.join(', ')}`);
console.log(`partners: ${Object.keys(partners).join(', ')}`);
console.log(`unlock environments: ${allowedEnvironments.join(', ')}`);
