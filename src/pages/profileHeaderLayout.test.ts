// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { ContactProfileHeader, ContactProfileAction } from '../components/ContactProfileHeader';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
function renderHeader(options?: React.ReactNode, name = 'Olivia Rico') {
  act(() => root.render(React.createElement(ContactProfileHeader, {
    name, backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(),
    actions: null, children: React.createElement('p', null, 'Sobre'),
    options: options || React.createElement('button', { type: 'button' }, 'Editar perfil'),
  })));
}
describe('contact profile header', () => {
  it('keeps secondary actions collapsed and closes them with Escape, restoring focus', () => {
    renderHeader();
    const trigger = host.querySelector('[aria-expanded]') as HTMLButtonElement;
    expect(host.textContent).not.toContain('Editar perfil');
    act(() => trigger.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const option = host.querySelector('.contact-profile-options-panel button') as HTMLButtonElement;
    option.focus();
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });
  it('closes on outside interaction and executes an option once', () => {
    const edit = vi.fn();
    renderHeader(React.createElement('button', { onClick: edit }, 'Editar perfil'));
    const trigger = host.querySelector('[aria-expanded]') as HTMLButtonElement;
    act(() => trigger.click());
    act(() => (host.querySelector('.contact-profile-options-panel button') as HTMLButtonElement).click());
    expect(edit).toHaveBeenCalledTimes(1);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    act(() => trigger.click());
    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
  it('renders untrusted profile names as text', () => {
    const name = '<img src=x onerror=alert(1)>';
    renderHeader(undefined, name);
    expect(host.querySelector('h1')?.textContent).toBe(name);
    expect(host.querySelector('h1 img')).toBeNull();
  });
  it('preserves disabled actions and invokes an enabled action once', () => {
    const action = vi.fn();
    const props = { icon: null, label: 'Reservar', onClick: action };
    act(() => root.render(React.createElement(ContactProfileAction, { ...props, disabled: true })));
    act(() => host.querySelector('button')?.click());
    expect(action).not.toHaveBeenCalled();
    act(() => root.render(React.createElement(ContactProfileAction, props)));
    act(() => host.querySelector('button')?.click());
    expect(action).toHaveBeenCalledTimes(1);
  });
  it('keeps the iOS glass, gradient and responsive inline navigation styles', () => {
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('background: #000000');
    expect(css).toContain(':root[data-theme="light"] .contact-profile-page');
    expect(css).toContain('backdrop-filter: blur(var(--glass-blur-regular))');
    expect(css).toContain('radial-gradient(circle at 35% 28%');
    expect(css).toContain('.contact-profile-header { display: contents; }');
    expect(css).toContain('.contact-profile-toolbar {\n  position: sticky');
    expect(css).toContain('.contact-profile-actions {\n  position: sticky');
    expect(css).toContain('.contact-profile-tabs {\n  position: static');
    expect(css).toContain('top: calc(66px + env(safe-area-inset-top))');
    expect(css).toContain('.contact-profile-poster img');
    expect(css).toContain('position: sticky');
    expect(css).toContain('object-fit: cover');
    expect(css).toContain('max-width: 640px');
    expect(css).toContain('--profile-card-radius: 12px');
    expect(css).toContain('#root .contact-profile-columns > main .bg-surface');
    expect(css).toContain('@supports not ((backdrop-filter: blur(1px))');
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(css).toContain('@media (max-width: 767px)');
    expect(css).toContain('.contact-profile-poster { left: 0; width: 100vw; }');
    expect(css).toContain('@media (min-width: 768px)');
    expect(css).toContain('.contact-profile-sidebar {');
  });

  it('uses the shared contact header on both profile pages', () => {
    for (const path of ['src/pages/ProfilePage.tsx', 'src/components/BusinessPage.tsx']) {
      const source = readSource(path);
      expect(source).toContain('<ContactProfileHeader');
      // Both pages resolve a Canvas-picked cartaz first (same
      // `resolveCanvasUrl(...entry, 'preview')` shape), falling back to the
      // uploaded cover/poster, then the avatar — the exact field names differ
      // (profile.cover/avatar vs profile.poster_url/avatar_url) but the
      // resolve-then-fall-back structure must stay identical on both.
      expect(source).toContain("backgroundImage={(");
      expect(source).toContain("resolveCanvasUrl(");
      expect(source).toContain("'preview')) || profile.");
      expect(source).toContain('className="contact-profile-tabs"');
      expect(source).toContain('aria-current={activeTab');
    }
  });
});
