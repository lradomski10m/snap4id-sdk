import { JsonDoc } from './json-doc';
import type { BridgeLogEntry } from './models';
import type { Clock, JsonStore } from './ports';
import { redactForLog, redactText } from './redact';

/** The app's bridge observer (`onBridgeMessage`): each entry once, and again (same `seq`) when a note is added. */
export type BridgeObserver = (entry: BridgeLogEntry) => void;

export const BRIDGE_LOG_DOC = 'bridge-log';
export const BRIDGE_LOG_CAP = 500;

/** Notes the host attaches to log entries; automated flows match on them. */
export const LogNote = {
  duplicate: 'duplicate',
  droppedDebug: 'dropped (debug)',
  rejectedOrigin: 'rejected origin',
  /** A page save / share request while the app disabled that capability: ignored. */
  capabilityDisabled: 'ignored (capability disabled)',
  invalid: (reason: string) => `invalid: ${reason}`,
} as const;

interface LogState {
  nextSeq: number;
  entries: BridgeLogEntry[];
}

export type NewLogEntry = Omit<BridgeLogEntry, 'seq' | 'at'>;

/** The process-lifetime store of a log that is not persisted. */
class MemoryLogStore implements JsonStore {
  private state: unknown = null;
  async read<T>(): Promise<T | null> {
    return this.state as T | null;
  }
  async write<T>(_name: string, value: T): Promise<void> {
    this.state = value;
  }
  async clear(): Promise<void> {
    this.state = null;
  }
}

/**
 * Every bridge message in either direction, redacted (`redactForLog`: no receipts, store secrets, JWS, PEM or
 * signed-URL query strings), the last 500 kept, numbered in arrival order; each entry is also handed to the app's
 * `onBridgeMessage` (an observer: it never changes behaviour, and a throwing one is ignored).
 *
 * Kept in memory for the process unless `persistTo` is given (opt-in, e.g. the test host's bridge log screen): the
 * component writes nothing about the bridge to the partner app's storage by default.
 */
export class BridgeLog {
  private readonly doc: JsonDoc<LogState>;

  constructor(
    persistTo: JsonStore | undefined,
    private readonly clock: Clock,
    private readonly observer?: BridgeObserver,
  ) {
    this.doc = new JsonDoc<LogState>(persistTo ?? new MemoryLogStore(), BRIDGE_LOG_DOC, () => ({
      nextSeq: 1,
      entries: [],
    }));
  }

  async entries(): Promise<BridgeLogEntry[]> {
    return (await this.doc.get()).entries;
  }

  /** Appends an entry; returns its sequence number. */
  async append(entry: NewLogEntry): Promise<number> {
    let seq = 0;
    let added: BridgeLogEntry | undefined;
    await this.doc.update((state) => {
      seq = state.nextSeq;
      const { note, payload, ...rest } = entry;
      added = {
        ...rest,
        ...(note === undefined ? {} : { note: redactText(note) }),
        payload: redactForLog(payload),
        seq,
        at: this.clock.now().toISOString(),
      };
      return { nextSeq: seq + 1, entries: [...state.entries, added].slice(-BRIDGE_LOG_CAP) };
    });
    if (added) this.observe(added);
    return seq;
  }

  /** Adds a note to an entry already logged (e.g. "duplicate", known only after handling). */
  async annotate(seq: number, rawNote: string): Promise<void> {
    const note = redactText(rawNote);
    const state = await this.doc.update((current) => ({
      ...current,
      entries: current.entries.map((entry) =>
        entry.seq === seq ? { ...entry, note: entry.note ? `${entry.note}; ${note}` : note } : entry,
      ),
    }));
    const annotated = state.entries.find((entry) => entry.seq === seq);
    if (annotated) this.observe(annotated);
  }

  private observe(entry: BridgeLogEntry): void {
    try {
      this.observer?.(entry);
    } catch {
      // An observer never changes behaviour.
    }
  }

  async clear(): Promise<void> {
    await this.doc.update((state) => ({ nextSeq: state.nextSeq, entries: [] }));
  }

  subscribe(listener: (entries: BridgeLogEntry[]) => void): () => void {
    return this.doc.subscribe((state) => listener(state.entries));
  }
}
