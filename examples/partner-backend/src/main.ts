/** Starts the partner backend: configuration from the environment, the Snap4ID client, the HTTP server, recovery. */
import { createPartnerClient } from '@snap4id-sdk/partner-api';
import { ConfigError, loadConfig } from './config';
import { createBackground, jsonLogger, type Deps } from './context';
import { createRecovery } from './recovery';
import { startServer } from './server';
import { openState } from './state';

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  console.error(`partner-backend refused to start: ${error.variable}: ${error.reason}`);
  process.exit(1);
}

const deps: Deps = {
  client: createPartnerClient({
    baseUrl: config.apiBaseUrl,
    partnerId: config.partnerId,
    keyId: config.keyId,
    privateKey: config.privateKeyPem,
  }),
  state: await openState(config.dataDir),
  partnerId: config.partnerId,
  partnerConfig: config.partnerConfig,
  policy: config.policy,
  dataDir: config.dataDir,
  log: jsonLogger(),
  now: () => new Date(),
  fetch,
  background: createBackground(),
};
const server = await startServer(deps, { port: config.port, host: config.host });
deps.log('info', 'partner-backend listening', { port: server.port, partnerId: config.partnerId });
createRecovery(deps).start(config.recoveryIntervalMs);
