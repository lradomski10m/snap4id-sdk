/** What the request handlers need. Tests pass their own `client`, `fetch` and `log`. */
import type { PartnerClient } from '@snap4id-sdk/partner-api';
import type { PortalConfig } from './config';
import type { State } from './state';

export interface Deps {
  config: PortalConfig;
  client: PartnerClient;
  state: State;
  fetch: typeof fetch;
  log: (message: string, details?: Record<string, unknown>) => void;
  /** Copies a paid job's files; see `photos.ts`. */
  syncPhoto: (jobId: string) => Promise<void>;
}

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}
