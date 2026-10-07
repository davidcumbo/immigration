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

const silentPass: Scenario = (options) => setTimeout(() => options.callback(`token-${++counter}`), 0);

beforeEach(() => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '0x4AAAA-test');
  widgets = new Map();
  scenario = silentPass;
  counter = 0;
  window.turnstile = {
    render: vi.fn((_el: HTMLElement | string, options: Options) => {
      const id = `w${widgets.size + 1}`;
      widgets.set(id, options);
      return id;
    }),
    execute: vi.fn((id: string | HTMLElement) => scenario(widgets.get(String(id))!)),
    reset: vi.fn(),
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
  it('renders an invisible, on-demand widget bound to its action', async () => {
    await mount({ action: 'signup' });
    const options = [...widgets.values()][0];
    expect(options).toMatchObject({
      sitekey: '0x4AAAA-test',
      action: 'signup',
      appearance: 'interaction-only',
      execution: 'execute',
      'refresh-expired': 'auto',
    });
    expect(window.turnstile!.execute).not.toHaveBeenCalled();
  });

  it('runs the check when a token is asked for, and resolves with it', async () => {
    const ref = await mount();
    let token = '';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toBe('token-1');
    expect(window.turnstile!.execute).toHaveBeenCalledTimes(1);
  });

  it('a token earned in the background (prime) is handed over at once, and only once', async () => {
    const ref = await mount();
    act(() => ref.current!.prime());
    await flush();
    let first = '';
    await act(async () => { first = await ref.current!.getToken(); });
    expect(first).toBe('token-1');
    expect(window.turnstile!.execute).toHaveBeenCalledTimes(1);
    act(() => ref.current!.reset());
    let second = '';
    await act(async () => { second = await ref.current!.getToken(); });
    expect(second).toBe('token-2');
    expect(window.turnstile!.execute).toHaveBeenCalledTimes(2);
  });

  it('a failed check rejects the request and the next one can still succeed', async () => {
    const ref = await mount();
    scenario = (options) => setTimeout(() => options['error-callback']('600010'), 0);
    await act(async () => {
      await expect(ref.current!.getToken()).rejects.toThrow('turnstile_600010');
    });
    scenario = silentPass;
    act(() => ref.current!.reset());
    let token = '';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toMatch(/^token-/);
  });

  it('tells the page when Cloudflare needs the visitor to interact, and when it is done', async () => {
    const seen: boolean[] = [];
    const ref = await mount({ onInteractiveChange: (value) => seen.push(value) });
    scenario = (options) => {
      options['before-interactive-callback']();
      setTimeout(() => {
        options.callback('solved-token');
        options['after-interactive-callback']();
      }, 0);
    };
    let token = '';
    await act(async () => { token = await ref.current!.getToken(); });
    expect(token).toBe('solved-token');
    expect(seen).toEqual([true, false]);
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
