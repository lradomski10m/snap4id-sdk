/** Starts the portal: settings from the environment, the Snap4ID client, the state file, the HTTP server. */
import { createPartnerClient } from '@snap4id-sdk/partner-api';
import { ConfigError, loadConfig } from './config';
import { createPhotoSync } from './photos';
import { startServer } from './server';
import { openState } from './state';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(`partner-portal refused to start: ${error.message}`);
  process.exit(1);
}

const { apiBaseUrl: baseUrl, partnerId, keyId, privateKey } = config;
const base = {
  config,
  client: createPartnerClient({ baseUrl, partnerId, keyId, privateKey }),
  state: await openState(config.dataDir),
  fetch,
  log: (message: string, details: Record<string, unknown> = {}) =>
    console.log(JSON.stringify({ time: new Date().toISOString(), message, ...details })),
};
await startServer({ ...base, syncPhoto: createPhotoSync(base) });
console.log(`partner-portal (${config.payment}): open ${config.portalOrigin}`);
