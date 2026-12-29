import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostToWeb } from '@snap4id-sdk/embed-protocol/web-host';
import { Snap4ID, type Snap4IDProps } from '../src/react';
import { job, ref, settle, SNAP4ID, type fakeViews } from './helpers';

/** The real `open` and `mount`, on views that show nothing. */
const fake = vi.hoisted(() => ({}) as { ui: ReturnType<typeof fakeViews> });
vi.mock('../src/default-entry', async () => {
  const { createEntry } = await import('../src/entry');
  const helpers = await import('./helpers');
  const { renderStartButton } = await import('../src/ui/button');
  fake.ui = helpers.fakeViews();
  const createView = fake.ui.createView;
  return createEntry({ createModalView: () => createView, createInlineView: () => createView, renderStartButton });
});

let partner = 0;
let props: Snap4IDProps;

beforeEach(() => {
  vi.useFakeTimers();
  // A partner of its own for every test: the memory of unfinished jobs lasts as long as the page.
  props = { partnerId: `school-${++partner}`, unlockUrl: '/unlock', origin: SNAP4ID };
  fake.ui.views.length = 0;
});
afterEach(async () => {
  cleanup();
  await settle();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.documentElement.lang = '';
});

const flush = () => act(() => settle());
async function show(element: React.ReactElement) {
  const view = render(element);
  await flush();
  return view;
}
const loads = () => fake.ui.views.flatMap(({ loads }) => loads);
const address = (path = '') => `${SNAP4ID}/embed/${props.partnerId}${path}`;
const load = (jobId?: string) => act(async () => void fake.ui.frame().load(jobId));
const says = (what: () => void) => act(async () => what());
const press = async (button: Element) => {
  fireEvent.click(button);
  await flush();
};
const button = (container: HTMLElement) => container.querySelector('button')!;
const sent = () => fake.ui.frame().received.map(({ type, payload }) => ({ type, payload }));

describe('modal', () => {
  it('renders a plain button, which opens the window', async () => {
    const view = await show(<Snap4ID {...props} className="mine" style={{ margin: 3 }} />);
    const start = button(view.container);
    expect(start.outerHTML).toBe('<button type="button" class="mine" style="margin: 3px;">Take ID photo</button>');
    expect(loads()).toEqual([]);
    await press(start);
    expect(loads()).toEqual([address()]);
    expect(document.activeElement).toBe(start);
    await load();
    expect(sent()[0]).toMatchObject({ payload: { display: 'modal' } });
  });

  it('labels the button in the page language, or as told', async () => {
    document.documentElement.lang = 'pl-PL';
    const view = await show(<Snap4ID {...props} />);
    expect(button(view.container).textContent).toBe('Zrób zdjęcie do dokumentu');
    view.rerender(<Snap4ID {...props} label="Photo" />);
    expect(button(view.container).textContent).toBe('Photo');
  });

  it('uses new props at the next opening', async () => {
    const view = await show(<Snap4ID {...props} />);
    await press(button(view.container));
    view.rerender(<Snap4ID {...props} jobId={job(3)} theme={{ a: 'b' }} />);
    await flush();
    expect(loads()).toEqual([address()]);
    await press(button(view.container));
    expect(loads()).toEqual([address(), address(`/job/${job(3)}`)]);
    await load(job(3));
    expect(sent()[0]).toMatchObject({ payload: { theme: { a: 'b' } } });
  });

  it.each([false, true])('unmounted while open: destroyed, without onClose (StrictMode: %s)', async (strict) => {
    const onClose = vi.fn();
    const element = <Snap4ID {...props} onClose={onClose} />;
    const view = await show(strict ? <StrictMode>{element}</StrictMode> : element);
    await press(button(view.container));
    await load();
    await says(() => fake.ui.frame().created(job(1)));
    view.unmount();
    expect(fake.ui.last().removed).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
    // Destroyed, so the job is forgotten.
    const again = await show(<Snap4ID {...props} />);
    await press(button(again.container));
    expect(loads().at(-1)).toBe(address());
  });
});

describe('two on one page with the same options (two children)', () => {
  it.each(['partner', 'snap4id'] as const)('payment %s: each button has its own photo', async (payment) => {
    const { unlockUrl, ...rest } = props;
    const each = payment === 'partner' ? { ...rest, unlockUrl } : rest;
    const view = await show(
      <>
        <Snap4ID {...(each as Snap4IDProps)} />
        <Snap4ID {...(each as Snap4IDProps)} />
      </>,
    );
    const [a, b] = view.container.querySelectorAll('button');
    await press(a!);
    await says(() => {
      fake.ui.frame().ready();
      fake.ui.frame().hello(undefined, payment);
      fake.ui.frame().created(job(1));
    });
    await says(() => fake.ui.last().events.onCloseRequested());
    await press(b!);
    expect(loads().at(-1)).toBe(address());
    await press(a!);
    expect(loads().at(-1)).toBe(address(`/job/${job(1)}`));
  });

  it('the same button for another unlock address has another photo', async () => {
    const view = await show(<Snap4ID {...props} unlockUrl="/unlock?child=1" />);
    await press(button(view.container));
    await load();
    await says(() => fake.ui.frame().created(job(1)));
    await says(() => fake.ui.last().events.onCloseRequested());
    view.rerender(<Snap4ID {...props} unlockUrl="/unlock?child=2" />);
    await press(button(view.container));
    expect(loads().at(-1)).toBe(address());
  });

  it('inline: each area has its own photo', async () => {
    const view = await show(
      <>
        <Snap4ID {...props} display="inline" />
        <Snap4ID {...props} display="inline" />
      </>,
    );
    const [first, second] = fake.ui.views;
    await act(async () => {
      first!.frame!.load();
      first!.frame!.created(job(1));
      first!.events.onCloseRequested();
      second!.events.onCloseRequested();
    });
    const [a, b] = view.container.querySelectorAll('button');
    await press(b!);
    expect(loads().at(-1)).toBe(address());
    await press(a!);
    expect(loads().at(-1)).toBe(address(`/job/${job(1)}`));
  });
});

describe('modal: the jobId of the portal', () => {
  it('a finished job stays when the portal clears it, and the next opening is new', async () => {
    const view = await show(<Snap4ID {...props} jobId={job(1)} />);
    await press(button(view.container));
    await load(job(1));
    await says(() => fake.ui.frame().completed(job(1)));
    view.rerender(<Snap4ID {...props} jobId="" />);
    await flush();
    expect(fake.ui.last().removed).toBe(0);
    await says(() => fake.ui.last().events.onCloseRequested());
    await press(button(view.container));
    expect(loads()).toEqual([address(`/job/${job(1)}`), address()]);
  });
});

describe('functions', () => {
  it('are always the latest, without a remount', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = await show(<Snap4ID {...props} display="inline" onJobCreated={first} />);
    await load();
    view.rerender(<Snap4ID {...props} display="inline" onJobCreated={second} />);
    await says(() => fake.ui.frame().created(job(1)));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith({ jobId: job(1) });
    expect(loads()).toHaveLength(1);
  });

  it('an inline arrow as unlock keeps the job, and the latest one is called', async () => {
    const calls: number[] = [];
    const element = (n: number) => (
      <Snap4ID
        partnerId={props.partnerId}
        origin={SNAP4ID}
        unlock={async () => {
          calls.push(n);
          return { status: 'unlocked' };
        }}
      />
    );
    const view = await show(element(1));
    await press(button(view.container));
    await load();
    await says(() => fake.ui.frame().created(job(1)));
    await says(() => fake.ui.last().events.onCloseRequested());
    view.rerender(element(2));
    await press(button(view.container));
    expect(loads().at(-1)).toBe(address(`/job/${job(1)}`));
    await load(job(1));
    await says(() => void fake.ui.frame().request(job(1), ref(1)));
    await flush();
    expect(calls).toEqual([2]);
    expect(fake.ui.frame().results[0]?.payload).toMatchObject({ status: 'succeeded' });
  });
});

describe('inline', () => {
  const inline = (over: Partial<Snap4IDProps> = {}) => <Snap4ID {...props} display="inline" {...over} />;

  it('mounts into its div', async () => {
    const view = await show(inline({ className: 'area', style: { height: 700 } }));
    expect(view.container.innerHTML).toBe('<div class="area" style="height: 700px;"></div>');
    expect(loads()).toEqual([address()]);
    await load();
    expect(sent()[0]).toMatchObject({ payload: { display: 'inline' } });
  });

  it('StrictMode gives exactly one iframe', async () => {
    await show(<StrictMode>{inline()}</StrictMode>);
    expect(loads()).toEqual([address()]);
    expect(fake.ui.views.filter(({ removed }) => !removed)).toHaveLength(1);
  });

  it('unmount destroys: no onClose, and the next one starts fresh', async () => {
    const onClose = vi.fn();
    const view = await show(inline({ onClose }));
    await load();
    await says(() => fake.ui.frame().created(job(1)));
    view.unmount();
    expect(fake.ui.last().removed).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
    await show(inline());
    expect(loads().at(-1)).toBe(address());
  });

  it.each([
    ['partnerId', { partnerId: 'another' }],
    ['unlockUrl', { unlockUrl: '/other' }],
    ['jobId', { jobId: job(2) }],
    ['origin', { origin: 'https://test.example' }],
  ] as const)('a new %s remounts', async (_name, over) => {
    const view = await show(inline());
    await load();
    view.rerender(inline(over));
    await flush();
    expect(loads()).toHaveLength(2);
    expect(fake.ui.views.map(({ removed }) => removed)).toEqual([1, 0]);
  });

  it('other props do not remount', async () => {
    const view = await show(inline());
    view.rerender(inline({ theme: { a: 'b' }, copy: {}, className: 'x', label: 'y', onError: () => {} }));
    await flush();
    expect(loads()).toHaveLength(1);
    expect(fake.ui.last().removed).toBe(0);
  });

  it('ignores the job it has just reported when the portal passes it back', async () => {
    const view = await show(inline());
    await load();
    await says(() => fake.ui.frame().created(job(1)));
    view.rerender(inline({ jobId: job(1) }));
    await flush();
    expect(loads()).toHaveLength(1);
  });

  it.each([
    ['reported by it', undefined],
    ['given to it', job(1)],
  ])('a finished job %s stays on screen when the portal clears it; the next start is new', async (_name, first) => {
    const view = await show(inline(first ? { jobId: first } : {}));
    await load(first);
    if (!first) await says(() => fake.ui.frame().created(job(1)));
    view.rerender(inline({ jobId: job(1) }));
    await says(() => fake.ui.frame().completed(job(1)));
    view.rerender(inline());
    await flush();
    expect(loads()).toHaveLength(1);
    expect(fake.ui.last().removed).toBe(0);
    await says(() => fake.ui.last().events.onCloseRequested());
    await press(button(view.container));
    expect(loads().slice(1)).toEqual([address()]);
    // Closed since, so passing the id again means "show it".
    await says(() => fake.ui.last().events.onCloseRequested());
    view.rerender(inline({ jobId: job(1) }));
    await flush();
    expect(loads().slice(2)).toEqual([address(`/job/${job(1)}`)]);
  });

  it('a different id still remounts, also after a cleared one', async () => {
    const view = await show(inline({ jobId: job(1) }));
    view.rerender(inline());
    view.rerender(inline({ jobId: job(1) }));
    await flush();
    expect(loads()).toHaveLength(1);
    view.rerender(inline({ jobId: job(2) }));
    await flush();
    expect(loads().at(-1)).toBe(address(`/job/${job(2)}`));
  });

  it('an empty jobId counts as absent', async () => {
    const view = await show(inline({ jobId: '' }));
    expect(loads()).toEqual([address()]);
    view.rerender(inline());
    await flush();
    expect(loads()).toHaveLength(1);
  });

  it('reads theme, copy and label anew after a close', async () => {
    const view = await show(inline({ theme: { a: '1' }, label: 'old' }));
    await load();
    view.rerender(inline({ theme: { a: '2' }, label: 'new' }));
    await says(() => fake.ui.last().events.onCloseRequested());
    expect(button(view.container).textContent).toBe('new');
    await press(button(view.container));
    await load();
    expect(sent()[0]).toMatchObject({ payload: { theme: { a: '2' } } });
  });

  it('is destroyed when the display changes', async () => {
    const view = await show(inline());
    view.rerender(<Snap4ID {...props} />);
    await flush();
    expect(fake.ui.last().removed).toBe(1);
    expect(button(view.container)).toBeTruthy();
  });
});

describe('consent', () => {
  it.each(['modal', 'inline'] as const)('%s: a changed value is sent to the open page, once', async (display) => {
    const element = (statistics: boolean) => <Snap4ID {...props} display={display} consent={{ statistics }} />;
    const view = await show(element(false));
    if (display === 'modal') await press(button(view.container));
    await load();
    for (const statistics of [false, true, true]) {
      view.rerender(element(statistics));
      await flush();
    }
    expect(sent().slice(1)).toEqual([{ type: HostToWeb.consentChanged, payload: { consent: { statistics: true } } }]);
    expect(loads()).toHaveLength(1);
  });

  it('with nothing open, the next opening has it', async () => {
    const view = await show(<Snap4ID {...props} />);
    view.rerender(<Snap4ID {...props} consent={{ statistics: true }} />);
    await press(button(view.container));
    await load();
    expect(sent()[0]).toMatchObject({ payload: { consent: { statistics: true } } });
  });
});
