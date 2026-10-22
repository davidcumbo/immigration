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

import { Modal, ModalLayer } from './Modal';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

function mount(element: React.ReactElement) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(element));
}

function dialogs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
}

function pressEscape() {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Modal', () => {
  it('opens on <body>, outside whatever surface rendered it, so no blurred or clipped parent can cut it', () => {
    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    const [dialog] = dialogs();
    expect(dialog).toBeDefined();
    expect(host!.contains(dialog)).toBe(false);
    expect(dialog.parentElement!.parentElement).toBe(document.body);
  });

  it('moves the focus to the dialog heading when it opens, so a keyboard user starts inside it', () => {
    mount(React.createElement(Modal, { title: 'Editar serviço', onClose: () => {}, children: React.createElement('p', null, 'corpo') }));
    const heading = document.querySelector('[role="dialog"] h3')!;
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
  });

  it('leaves the focus on a field that asked for it, so the phone keyboard opens for it', () => {
    mount(React.createElement(Modal, {
      title: 'Nova coleção',
      onClose: () => {},
      children: React.createElement('input', { autoFocus: true, 'aria-label': 'nome' }),
    }));
    expect(document.activeElement).toBe(document.querySelector('input[aria-label="nome"]'));
  });

  it('labels its close button with the translated word, not a literal English one', () => {
    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    const close = document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label]')!;
    expect(close.getAttribute('aria-label')).toBe('close');
  });

  it('returns the focus to what opened it when it closes, even when a field inside took it first', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);

    mount(React.createElement(Modal, {
      title: 'Horário',
      onClose: () => {},
      children: React.createElement('input', { autoFocus: true }),
    }));
    expect(document.activeElement).not.toBe(opener);

    act(() => root!.unmount());
    root = undefined;
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('closes on Escape through the caller, and only the caller decides', () => {
    const onClose = vi.fn();
    mount(React.createElement(Modal, { title: 'Horário', onClose, children: null }));
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes only the dialog in front on Escape, never the one under it too', () => {
    const closeUnder = vi.fn();
    const closeFront = vi.fn();
    mount(React.createElement(Modal, { title: 'Por baixo', onClose: closeUnder, children: null }));
    // A dialog opened from inside the first one, as the reason dialog opens from a card.
    act(() => root!.render(React.createElement(Modal, {
      title: 'Por baixo',
      onClose: closeUnder,
      children: React.createElement(Modal, { title: 'À frente', onClose: closeFront, children: null }),
    })));
    pressEscape();
    expect(closeFront).toHaveBeenCalledTimes(1);
    expect(closeUnder).not.toHaveBeenCalled();
  });

  it('makes the page behind inert while it is open, so Tab cannot leave it, and releases it on close', () => {
    const page = document.createElement('main');
    document.body.append(page);
    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    const dialogHost = dialogs()[0].parentElement!;
    expect(page.hasAttribute('inert')).toBe(true);
    expect(host!.hasAttribute('inert')).toBe(true);
    expect(dialogHost.hasAttribute('inert')).toBe(false);

    act(() => root!.unmount());
    root = undefined;
    expect(page.hasAttribute('inert')).toBe(false);
    page.remove();
  });

  it('keeps an element someone else made inert inert after it closes', () => {
    const page = document.createElement('main');
    page.setAttribute('inert', '');
    document.body.append(page);
    mount(React.createElement(Modal, { title: 'Horário', onClose: () => {}, children: null }));
    act(() => root!.unmount());
    root = undefined;
    expect(page.hasAttribute('inert')).toBe(true);
    page.remove();
  });

  it('takes the layer of the surface it opens from, and an explicit layer over that', () => {
    mount(React.createElement(ModalLayer.Provider, { value: 'z-[10001]' },
      React.createElement(Modal, { title: 'Motivo', onClose: () => {}, children: null })));
    expect(dialogs()[0].parentElement!.className).toContain('z-[10001]');
    act(() => root!.render(React.createElement(Modal, { title: 'Motivo', onClose: () => {}, children: null, layer: 'z-[150]' })));
    expect(dialogs()[0].parentElement!.className).toContain('z-[150]');
  });
});
