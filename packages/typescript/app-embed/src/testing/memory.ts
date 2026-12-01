/**
 * In-memory implementations of the core ports, for unit tests (and any environment without a device).
 */
import {
  parseHostToWeb,
  ReceiptKind,
  type HostToWebMessage,
  type HostToWebType,
  type Receipt,
} from '@snap4id-sdk/embed-protocol';
import {
  CorruptDocumentError,
  DownloadError,
  type BridgeSender,
  type Clock,
  type FakeDialogChoice,
  type FakePurchaseDialog,
  type FileStore,
  type HostBackend,
  type JsonStore,
  type MediaPort,
  type PurchaseRequest,
  type ReceiptContext,
} from '../core/ports';

/** JSON documents in a Map; values are deep-copied so callers never share state with the store. */
export class MemoryJsonStore implements JsonStore {
  readonly docs = new Map<string, string>();

  async read<T>(name: string): Promise<T | null> {
    const raw = this.docs.get(name);
    if (raw === undefined) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      const aside = `${name}.corrupt`;
      this.docs.set(aside, raw);
      this.docs.delete(name);
      throw new CorruptDocumentError(name, aside);
    }
  }

  async write<T>(name: string, value: T): Promise<void> {
    this.docs.set(name, JSON.stringify(value));
  }

  async clear(): Promise<void> {
    this.docs.clear();
  }
}

/** `hang`: the GET never answers (the core's download timeout must end it). */
export type DownloadBehaviour = 'ok' | 'offline' | 'expired' | 'full' | 'hang';

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

/** Files "downloaded" into memory. `behaviour(url)` decides per URL whether the GET works. */
export class MemoryFileStore implements FileStore {
  /** localUri → bytes */
  readonly stored = new Map<string, number>();
  readonly downloads: string[] = [];
  behaviour: (url: string) => DownloadBehaviour = () => 'ok';

  async download(url: string, jobId: string, filename: string): Promise<{ localUri: string; bytes: number }> {
    this.downloads.push(url);
    const behaviour = this.behaviour(url);
    if (behaviour === 'offline') throw new DownloadError('network request failed');
    if (behaviour === 'expired') throw new DownloadError('link expired', 410);
    if (behaviour === 'full') throw new Error('no space left on device');
    if (behaviour === 'hang') return never();
    const localUri = `memory://jobs/${jobId}/${filename}`;
    const bytes = url.length * 100;
    this.stored.set(localUri, bytes);
    return { localUri, bytes };
  }

  async exists(localUri: string): Promise<boolean> {
    return this.stored.has(localUri);
  }

  async deleteJob(jobId: string): Promise<void> {
    for (const uri of [...this.stored.keys()]) if (uri.startsWith(`memory://jobs/${jobId}/`)) this.stored.delete(uri);
  }

  async deleteAll(): Promise<void> {
    this.stored.clear();
  }

  filesOf(jobId: string): string[] {
    return [...this.stored.keys()].filter((uri) => uri.startsWith(`memory://jobs/${jobId}/`));
  }
}

export class RecordingMedia implements MediaPort {
  readonly saved: string[] = [];
  readonly shared: string[] = [];

  async saveToLibrary(localUri: string): Promise<void> {
    this.saved.push(localUri);
  }

  async share(localUri: string): Promise<void> {
    this.shared.push(localUri);
  }
}

/** Records what the host sent to the page; every message is checked against the contract. */
export class RecordingSender implements BridgeSender {
  readonly sent: HostToWebMessage[] = [];

  send(message: HostToWebMessage): void {
    const parsed = parseHostToWeb(JSON.stringify(message));
    if (!parsed.ok) throw new Error(`host sent an invalid message: ${parsed.error}`);
    this.sent.push(parsed.message);
  }

  ofType<T extends HostToWebType>(type: T): Extract<HostToWebMessage, { type: T }>[] {
    return this.sent.filter((m): m is Extract<HostToWebMessage, { type: T }> => m.type === type);
  }

  last(): HostToWebMessage | undefined {
    return this.sent[this.sent.length - 1];
  }
}

/** A key for a receipt's transaction without decoding it (test receipts need not be decodable). */
function transactionKey(receipt: Receipt): string {
  switch (receipt.kind) {
    case ReceiptKind.fake:
      return receipt.transactionId;
    case ReceiptKind.appStore:
      return receipt.jws;
    case ReceiptKind.play:
      return receipt.originalJson;
  }
}

/**
 * The test host backend's `POST /purchases { jobId, paymentRef, receipt, price? }`, in memory: idempotent by
 * transaction, can be made to fail or hang.
 */
export class FakeHostBackend implements HostBackend {
  readonly calls: ({ jobId: string; receipt: Receipt } & ReceiptContext)[] = [];
  readonly unlocked = new Map<string, string>();
  failWith: string | null = null;
  /** Never answer (the core's backend timeout must end the call). */
  hang = false;

  async submitReceipt(
    jobId: string,
    receipt: Receipt,
    context: ReceiptContext,
  ): Promise<{ unlocked: true; transactionId: string }> {
    this.calls.push({ jobId, receipt, ...context });
    if (this.hang) return never();
    if (this.failWith) throw new Error(this.failWith);
    const transactionId = transactionKey(receipt);
    this.unlocked.set(transactionId, jobId);
    return { unlocked: true, transactionId };
  }
}

export class ManualClock implements Clock {
  constructor(private current = new Date('2026-11-13T10:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

/** The fake store's dialog, answering from a queue of choices (default: succeed). */
export class ScriptedDialog implements FakePurchaseDialog {
  readonly requests: PurchaseRequest[] = [];
  private readonly choices: FakeDialogChoice[] = [];
  private gate: Promise<void> | null = null;

  answer(...choices: FakeDialogChoice[]): this {
    this.choices.push(...choices);
    return this;
  }

  /** Holds the dialog open until the returned function is called (for "busy" tests). */
  hold(): () => void {
    let release = () => undefined as void;
    this.gate = new Promise<void>((resolve) => (release = resolve));
    return () => release();
  }

  async choose(request: PurchaseRequest): Promise<FakeDialogChoice> {
    this.requests.push(request);
    if (this.gate) await this.gate;
    return this.choices.shift() ?? 'succeed';
  }
}
