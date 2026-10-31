// @vitest-environment jsdom
import React, { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TurnstileWidget, type TurnstileWidgetHandle } from './TurnstileWidget';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Options = Record<string, any>;
type Scenario = (options: Options) => void;

let widgets: Map<string, Options>;
let scenario: Scenario;
let container: HTMLDivElement;
let root: Root;
let counter = 0;

/**
 * Runs a widget's callback on a later tick — unless the widget was removed by then: Cloudflare's
 * remove() cancels every callback, and a check left running by one test must not answer in the next.
 */
const later = (options: Options, answer: () => void) =>
  setTimeout(() => { if ([...widgets.values()].includes(options)) answer(); }, 0);

const silentPass: Scenario = (options) => later(options, () => options.callback(`token-${++counter}`));

beforeEach(() => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAA-test');
  widgets = new Map();
  scenario = silentPass;
  counter = 0;
  // Like Cloudflare with execution 'render': the check runs on render, and again on reset.
  window.turnstile = {
    render: vi.fn((_el: HTMLElement | string, options: Options) => {
      const id = `w${widgets.size + 1}`;
      widgets.set(id, options);
      scenario(options);
      return id;
    }),
    execute: vi.fn(),
    reset: vi.fn((id?: string) => {
      const options = id ? widgets.get(id) : undefined;
      if (options) scenario(options);
    }),
    remove: vi.fn((id?: string) => { if (id) widgets.delete(id); }),
  };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete window.turnstile;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function mount(props: Partial<React.ComponentProps<typeof TurnstileWidget>> = {}) {
  const ref = createRef<TurnstileWidgetHandle>();
  await act(async () => {
    root.render(React.createElement(TurnstileWidget, { ref, action: 'signin', ...props }));
  });
  // Let the script promise (already loaded: window.turnstile exists) settle and render.
  await act(async () => { await Promise.resolve(); });
  return ref;
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe('TurnstileWidget', () => {
  it('renders a visible widget, bound to its action, whose check starts at once', async () => {
    await mount({ action: 'signup' });
    const options = [...widgets.values()][0];
    expect(options).toMatchObject({
      sitekey: '0x4AAAA-test',
      action: 'signup',
      appearance: 'always',
      execution: 'render',
      'refresh-expired': 'auto',
    });
    expect(window.turnstile!.render).toHaveBeenCalledTimes(1);
    expect(window.turnstile!.execute).not.toHaveBeenCalled();
  });

  it('hands over the token the check earned, only once; reset earns the next', async () => {
    const ref = await mount();
    await flush();
    let first = '';
    await act(async () => { first = await ref.current!.getToken(); });
    expect(first).toBe('token-1');
    act(() => ref.current!.reset());
    let second = '';
    await act(async () => { second = await ref.current!.getToken(); });
    expect(second).toBe('token-2');
    expect(window.turnstile!.reset).toHaveBeenCalledTimes(1);
  });

  it('a request made before the visitor ticks the box waits for the tick', async () => {
    let tick = () => {};
    scenario = (options) => { tick = () => options.callback('ticked-token'); };
    const ref = await mount();
    let token = '';
    const waiting = ref.current!.getToken().then((value) => { token = value; });
    await flush();
    expect(token).toBe('');
    await act(async () => { tick(); await waiting; });
    expect(token).toBe('ticked-token');
    expect(window.turnstile!.reset).not.toHaveBeenCalled();
  });

  it('a failed check rejects the request, and the next request runs it again', async () => {
    scenario = (options) => later(options, () => options['error-callback']('600010'));
    const ref = await mount();
    await flush();
    await act(async () => {
      await expect(ref.current!.getToken()).rejects.toThrow('turnstile_600010');
    });
    scenario = silentPass;
    let token = '';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toMatch(/^token-/);
    expect(window.turnstile!.reset).toHaveBeenCalledTimes(2);
  });

  it('a token too old to trust is not used: the check runs again', async () => {
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    const ref = await mount();
    await flush();
    now.mockReturnValue(start + 280_000);
    let token = '';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toBe('token-2');
    expect(window.turnstile!.reset).toHaveBeenCalledTimes(1);
  });

  it('a new action renders a new widget for it', async () => {
    await mount({ action: 'signin' });
    await mount({ action: 'recover' });
    expect(window.turnstile!.remove).toHaveBeenCalledWith('w1');
    expect([...widgets.values()].map((options) => options.action)).toEqual(['recover']);
  });

  it('without a site key nothing renders and the token is empty (the server then refuses)', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    const ref = await mount();
    expect(window.turnstile!.render).not.toHaveBeenCalled();
    let token = 'x';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toBe('');
  });
});
