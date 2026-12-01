/**
 * Recovery: what a crash, an outage or a slow download left behind. Runs at start and then on an interval, one run at
 * a time. Purchases still `unlock_pending` are unlocked again; jobs still `paid_pending_files` get their files copied.
 * Jobs live 30 days in production (7 on DEV), so what is gone is marked `expired` and never asked for again.
 */
import type { Deps } from './context';
import { copyJobFiles } from './files';
import { markRefundDue, markUnlocked, sendUnlock } from './purchases';

export interface RecoveryResult {
  unlocked: number;
  refundDue: number;
  stillPending: number;
  filesCopied: number;
}

export interface Recovery {
  runOnce(): Promise<RecoveryResult | null>;
  start(intervalMs: number): void;
  stop(): void;
}

export function createRecovery(deps: Deps): Recovery {
  let running = false;
  let timer: NodeJS.Timeout | undefined;

  async function runOnce(): Promise<RecoveryResult | null> {
    if (running) return null;
    running = true;
    const result: RecoveryResult = { unlocked: 0, refundDue: 0, stillPending: 0, filesCopied: 0 };
    try {
      for (const { jobId, transactionId, unlock, state } of Object.values(deps.state.data.purchases)) {
        if (state !== 'unlock_pending') continue;
        const outcome = await sendUnlock(deps, jobId, unlock);
        if (outcome.kind === 'unlocked') {
          await markUnlocked(deps, transactionId, outcome.orderCode);
          result.unlocked += 1;
        } else if (outcome.kind === 'already_paid') {
          await markRefundDue(deps, transactionId, outcome.requestId);
          result.refundDue += 1;
        } else result.stillPending += 1;
      }
      for (const job of Object.values(deps.state.data.jobs)) {
        if (job.state === 'paid_pending_files' && (await copyJobFiles(deps, job.jobId)) === 'copied') {
          result.filesCopied += 1;
        }
      }
      deps.log('info', 'recovery run finished', { ...result });
      return result;
    } catch (error) {
      deps.log('error', 'recovery run failed', { reason: (error as Error).name });
      return null;
    } finally {
      running = false;
    }
  }

  return {
    runOnce,
    start(intervalMs) {
      void runOnce();
      timer = setInterval(() => void runOnce(), intervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
