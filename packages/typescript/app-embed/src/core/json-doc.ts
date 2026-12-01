import { CorruptDocumentError, type JsonStore } from './ports';

/**
 * One JSON document in a JsonStore, cached in memory. Updates are serialized so concurrent writers never lose each
 * other's changes; subscribers are told after each persisted change. A failed read is not cached (the next get reads
 * again); a corrupt document (set aside by the store) starts over from `initial()`, like the backend's Ledger.
 */
export class JsonDoc<T> {
  private cache: T | undefined;
  private loading: Promise<T> | undefined;
  private corruption: CorruptDocumentError | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<(value: T, previous: T) => void>();

  constructor(
    private readonly store: JsonStore,
    private readonly name: string,
    private readonly initial: () => T,
    private readonly normalize: (stored: T) => T = (stored) => stored,
  ) {}

  async get(): Promise<T> {
    if (this.cache !== undefined) return this.cache;
    this.loading ??= this.load();
    return this.loading;
  }

  /** Set when the document started over after a corrupt read (where the bad content was kept). */
  get recoveredFrom(): CorruptDocumentError | undefined {
    return this.corruption;
  }

  private async load(): Promise<T> {
    try {
      const stored = await this.store.read<T>(this.name);
      this.cache = stored === null ? this.initial() : this.normalize(stored);
    } catch (error) {
      if (!(error instanceof CorruptDocumentError)) {
        this.loading = undefined;
        throw error;
      }
      this.corruption = error;
      this.cache = this.initial();
    }
    return this.cache;
  }

  /** Applies `change` to the current value and persists the result; returns it. */
  update(change: (current: T) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const previous = await this.get();
      const next = change(previous);
      await this.store.write(this.name, next);
      this.cache = next;
      for (const listener of [...this.listeners]) listener(next, previous);
      return next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  reset(): Promise<T> {
    return this.update(() => this.initial());
  }

  subscribe(listener: (value: T, previous: T) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
