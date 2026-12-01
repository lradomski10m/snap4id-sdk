/** What every handler needs. Built once in `main.ts`; tests build it with fakes (a fake Partner API client, a fake clock). */
import type { PartnerClient } from '@snap4id-sdk/partner-api';
import type { DeploymentPolicy, PartnerConfig } from '@snap4id-sdk/purchase-verifier';
import type { State } from './state';

/** The three Partner API client operations the backend uses. */
export type Snap4idClient = Pick<PartnerClient, 'unlock' | 'getJob' | 'verifyWebhook'>;

/** One JSON line per call. Callers pass only identifiers: never receipts, signatures, keys or URL query strings. */
export type Logger = (
  level: 'info' | 'warn' | 'error',
  message: string,
  fields?: Record<string, string | number | boolean | undefined>,
) => void;

/** An HTTP answer, plus what the request log line names. */
export interface Reply {
  status: number;
  body: unknown;
  jobId?: string | undefined;
  transactionId?: string | undefined;
  requestId?: string | undefined;
}

export interface Deps {
  client: Snap4idClient;
  state: State;
  partnerId: string;
  partnerConfig: PartnerConfig;
  policy: DeploymentPolicy;
  dataDir: string;
  log: Logger;
  now: () => Date;
  fetch: typeof fetch;
  /** Background work (file copies after a webhook answer), so a test can wait for it. */
  background: { track(task: Promise<unknown>): void; idle(): Promise<void> };
}

export function createBackground(): Deps['background'] {
  const tasks = new Set<Promise<unknown>>();
  return {
    track(task) {
      const settled = task.catch(() => undefined).finally(() => tasks.delete(settled));
      tasks.add(settled);
    },
    async idle() {
      while (tasks.size > 0) await Promise.all(tasks);
    },
  };
}

export const jsonLogger =
  (write: (line: string) => void = (line) => process.stdout.write(`${line}\n`)): Logger =>
  (level, message, fields) =>
    write(JSON.stringify({ level, message, ...fields }));
