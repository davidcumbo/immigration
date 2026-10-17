// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The panel's entrance motion is not what these tests are about: a plain element stands in for it.
vi.mock('motion/react', () => {
  const plain = (tag: string) => (props: Record<string, unknown>) => {
    const rest = { ...props };
    for (const key of ['initial', 'animate', 'exit', 'transition']) delete rest[key];
    return React.createElement(tag, rest);
  };
  return { motion: { div: plain('div') } };
});
vi.mock('./PlatformMotion', () => ({ usePlatformReducedMotion: () => true }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { Modal } from './Modal';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

function mount(element: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(element));
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Modal', () => {
  it('moves the focus to the dialog heading when it opens, so a keyboard user starts inside it', () => {
    mount(React.createElement(Modal, { title: 'Editar serviço', onClose: () => {}, children: React.createElement('p', null, 'corpo') }));
    const heading = host!.querySelector('h3')!;
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
  });

  it('labels its close button with the translated word, not a literal English one', () => {
    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    const close = host!.querySelector<HTMLButtonElement>('button[aria-label]')!;
    expect(close.getAttribute('aria-label')).toBe('close');
  });

  it('returns the focus to what opened it when it closes', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);

    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    expect(document.activeElement).not.toBe(opener);

    act(() => root!.unmount());
    root = undefined;
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('closes on Escape through the caller, and only the caller decides', () => {
    const onClose = vi.fn();
    mount(React.createElement(Modal, { title: 'Horário', onClose, children: null }));
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
