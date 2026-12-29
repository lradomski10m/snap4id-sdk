import { vi } from 'vitest';
import {
  HostToWeb,
  PROTOCOL_VERSION,
  WebToHost,
  type PageMessage,
} from '@snap4id-sdk/embed-protocol/web-host';
import type { CreateView, Failure, SessionView, ViewEvents } from '../src/internal';

export const SNAP4ID = 'https://snap4.id';
export const job = (n: number) => `eu-00000000-0000-4000-8000-00000000000${n}`;
export const ref = (n: number) => `9b1d2c3e-4f5a-4b6c-8d7e-0f1a2b3c4d5${n}`;
export const artifact = {
  code: 'photo',
  title: 'Photo',
  mimeType: 'image/jpeg',
  filename: 'photo.jpg',
  url: 'https://files.example/photo.jpg',
  expiresAt: '2027-01-01T00:00:00Z',
};

type Payload<T extends PageMessage['type']> = Extract<PageMessage, { type: T }>['payload'];
export interface Received {
  type: string;
  payload: Record<string, unknown>;
  replyTo?: string;
}

/** The iframe's window: keeps what the script sends, and speaks as the Snap4ID page. */
export class FakeFrame {
  readonly posts: Array<{ data: unknown; target: string }> = [];
  private static ids = 0;

  postMessage(data: unknown, target: string): void {
    this.posts.push({ data, target });
  }
  /** Messages said so far, in any frame; the next one's id is `page-<sentCount + 1>`. */
  get sentCount(): number {
    return FakeFrame.ids;
  }
  /** The envelopes received, parsed. */
  get received(): Received[] {
    return this.posts.filter(({ data }) => typeof data === 'string').map(({ data }) => JSON.parse(data as string));
  }
  get connects(): number {
    return this.posts.filter(({ data }) => typeof data === 'object').length;
  }
  deliver(data: unknown, origin = SNAP4ID, source: unknown = this): void {
    window.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }));
  }
  /** Returns the message id. */
  say<T extends PageMessage['type']>(type: T, payload: Payload<T>, v = 1): string {
    const id = `page-${++FakeFrame.ids}`;
    this.deliver(JSON.stringify({ v, id, type, payload }));
    return id;
  }
  ready(): void {
    this.deliver({ snap4id: 'ready', v: 1 });
  }
  refuse(reason: string): void {
    this.deliver({ snap4id: 'refused', v: 1, reason });
  }
  hello(
    jobId?: string,
    payment: 'partner' | 'snap4id' = 'partner',
    protocolVersion: string = PROTOCOL_VERSION,
  ): string {
    return this.say(WebToHost.hello, {
      protocolVersion,
      page: { partnerId: 'demo-school', ...(jobId && { jobId }) },
      payment,
    });
  }
  /** A page load that gets through: ready, then hello. */
  load(jobId?: string): string {
    this.ready();
    return this.hello(jobId);
  }
  created(jobId: string): void {
    this.say(WebToHost.jobCreated, { jobId });
  }
  request(jobId: string, paymentRef: string): string {
    return this.say(WebToHost.purchaseRequest, { jobId, paymentRef });
  }
  completed(jobId: string): void {
    this.say(WebToHost.jobCompleted, { jobId, orderCode: 'ABC123', artifacts: [artifact] });
  }
  get hellos(): Received[] {
    return this.received.filter(({ type }) => type === HostToWeb.hello);
  }
  get results(): Received[] {
    return this.received.filter(({ type }) => type === HostToWeb.purchaseResult);
  }
}

/** A view that shows nothing and remembers what it was asked to do. */
export class FakeView implements SessionView {
  readonly loads: string[] = [];
  readonly failures: Failure[] = [];
  frame: FakeFrame | null = null;
  removed = 0;
  constructor(readonly events: ViewEvents) {}

  showFrame(src: string): void {
    if (this.removed) return;
    this.loads.push(src);
    this.frame ??= new FakeFrame();
  }
  frameWindow(): Window | null {
    return this.frame as unknown as Window | null;
  }
  showFailure(failure: Failure): void {
    if (this.removed) return;
    this.failures.push(failure);
    this.frame = null;
  }
  remove(): void {
    this.removed++;
    this.frame = null;
  }
}

export function fakeViews(): {
  views: FakeView[];
  createView: CreateView;
  last: () => FakeView;
  frame: () => FakeFrame;
} {
  const views: FakeView[] = [];
  const last = () => views.at(-1) as FakeView;
  return {
    views,
    createView(events) {
      views.push(new FakeView(events));
      return last();
    },
    last,
    frame: () => last().frame as FakeFrame,
  };
}

/** Lets pending microtasks run without moving the fake clock. */
export const settle = () => vi.advanceTimersByTimeAsync(0);
