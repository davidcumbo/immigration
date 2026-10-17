// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { latestMigrationDefinition } from '../test/migrations';
import { ContactProfileHeader, ContactProfileAction } from '../components/ContactProfileHeader';

/** ProfilePage's PROFILE_PAGE_COLUMNS: what it holds of a profile row (your own comes from profiles_private). */
function pageColumns(page: string): string[] {
  const list = page.match(/const PROFILE_PAGE_COLUMNS = \[([^\]]*)\] as const;/)?.[1] ?? '';
  return [...list.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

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
  it('keeps the responsive inline navigation styles and draws its glass with the platform liquid', () => {
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('background: #000000');
    expect(css).toContain(':root[data-theme="light"] .contact-profile-page');
    // The glass is `ui-liquid` (the owner's iOS 26 reference), not a profile-only recipe: the old
    // gradient pill is gone and the content cards read the same liquid tokens.
    expect(css).not.toContain('radial-gradient(circle at 35% 28%');
    expect(css).toContain('box-shadow: var(--lg-contour), var(--lg-lift)');
    expect(css).toContain('backdrop-filter: blur(var(--lg-blur))');
    expect(css).toContain('.contact-profile-header { display: contents; }');
    expect(css).toContain('.contact-profile-toolbar {\n  position: sticky');
    expect(css).toContain('.contact-profile-actions {\n  position: sticky');
    // Inline in the page, never sticky or fixed; `relative` only so the glass layers have a box.
    expect(css).toContain('.contact-profile-tabs {\n  position: relative');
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
      expect(source).toContain('className="contact-profile-tabs ui-liquid"');
      expect(source).toContain('aria-current={activeTab');
    }
  });

  // The cartaz is `position: fixed` inside the page element. A transformed ancestor becomes
  // the containing block of a fixed descendant, so the page's old `scale: 0.95 → 1` entrance
  // sized the poster to the scroll container (zoomed in), then released it to the viewport
  // when motion wrote `transform: none` (visibly shrinking) — the "opens zoomed, then shrinks"
  // bug. The page may fade in; it may never animate a transform (scale, x, y, rotate).
  it('fades the profile pages in without a transform, so the fixed cartaz is never re-parented', () => {
    for (const file of ['src/pages/ProfilePage.tsx', 'src/components/BusinessPage.tsx']) {
      const source = readSource(file);
      const wrapper = source.match(/<motion\.div[^>]*contact-profile-page[^>]*>/)?.[0];
      expect(wrapper, `${file}: page wrapper`).toBeTruthy();
      const animated = [...wrapper!.matchAll(/(?:initial|animate|exit)=\{\{([^}]*)\}\}/g)].map((match) => match[1].trim());
      expect(animated.length, `${file}: animated props`).toBeGreaterThan(0);
      for (const props of animated) expect(props, file).toMatch(/^opacity: [\d.]+$/);
    }
  });

  // Every read path the profile page uses must carry the cartaz columns. They were added to
  // the table (poster_url 2026-09-17, poster_background_id 2026-09-25) and only the owner's
  // direct select kept up: visitors read through get_profile_by_id and the Worker-cached
  // get_cached_profile_view and saw the avatar in place of the cartaz, and the session view
  // profiles_private seeded the editor without poster_background_id, so any save erased a
  // Canvas cartaz. A column the page renders has to exist in all four, or it is a bug waiting
  // for whoever reads through the path that lacks it.
  it('exposes the cartaz columns on every read path the profile page uses', () => {
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(pageColumns(page)).toEqual(expect.arrayContaining(['poster_url', 'poster_background_id']));

    const direct = latestMigrationDefinition(/CREATE OR REPLACE FUNCTION public\.get_profile_by_id\(/i, /\$function\$;|\$\$;/);
    expect(direct).toContain("'poster_url', p.poster_url");
    expect(direct).toContain("'poster_background_id', p.poster_background_id");

    const cached = latestMigrationDefinition(/create or replace function public\.get_cached_profile_view\(/i, /\n\$\$;/);
    expect(cached).toContain("'poster_url', p.poster_url");
    expect(cached).toContain("'poster_background_id', p.poster_background_id");

    const view = latestMigrationDefinition(/create or replace view public\.profiles_private\b/i, /;\s*\n/);
    expect(view).toContain('p.poster_url');
    expect(view).toContain('p.poster_background_id');
  });

  // The destination country (owner, 2026-10-09: "Ponha também país de Destino") is rendered next
  // to the origin and the current location, so the same rule holds: all four paths, or a visitor
  // sees no destination where the owner sees one. The session view also carries the codes the
  // editor writes, so its fallback seed never shows a place as blank.
  it('exposes the destination on every read path the profile page uses', () => {
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(pageColumns(page)).toContain('destination_country');
    expect(page).toContain("t('destinationCountry')");

    const direct = latestMigrationDefinition(/CREATE OR REPLACE FUNCTION public\.get_profile_by_id\(/i, /\$function\$;|\$\$;/);
    expect(direct).toContain("'destination_country', p.destination_country");

    const cached = latestMigrationDefinition(/create or replace function public\.get_cached_profile_view\(/i, /\n\$\$;/);
    expect(cached).toContain("'destination_country', p.destination_country");

    const view = latestMigrationDefinition(/create or replace view public\.profiles_private\b/i, /;\s*\n/);
    for (const column of ['destination_country_code', 'destination_country', 'country_code', 'origin_country_code', 'current_city_id', 'origin_city_id']) {
      expect(view).toContain(`p.${column}`);
    }
  });

  // Your own profile is the session's row (profiles_private) cut down to the page's columns, so a
  // column the page lists but the view lacks would simply be blank on your own profile.
  it('lists only columns the session view has', () => {
    const view = latestMigrationDefinition(/create or replace view public\.profiles_private\b/i, /;\s*\n/);
    const columns = pageColumns(readSource('src/pages/ProfilePage.tsx'));
    expect(columns.length).toBeGreaterThan(20);
    for (const column of columns) expect(view, column).toMatch(new RegExp(`\\bp\\.${column}\\b`));
    expect(columns).not.toContain('email');
  });

  it('draws every glass surface of the header with the platform liquid', () => {
    const source = readSource('src/components/ContactProfileHeader.tsx');
    for (const surface of ['contact-profile-control', 'contact-profile-options-panel', 'contact-profile-avatar', 'contact-profile-action']) {
      expect(source).toContain(`className="${surface} ui-liquid"`);
    }
  });

  it('marks the page as dark liquid only while a cartaz is shown, and clears it on unmount', () => {
    const page = document.createElement('div');
    page.className = 'contact-profile-page';
    host.appendChild(page);
    const pageRoot = createRoot(page);
    const render = (backgroundImage: string | null) => act(() => pageRoot.render(React.createElement(ContactProfileHeader, {
      name: 'Olivia Rico', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(),
      actions: null, children: null, backgroundImage,
    })));
    render('https://example.com/cartaz.jpg');
    expect(page.dataset.liquid).toBe('dark');
    render(null);
    expect(page.dataset.liquid).toBeUndefined();
    render('https://example.com/cartaz.jpg');
    act(() => pageRoot.unmount());
    expect(page.dataset.liquid).toBeUndefined();
  });
});
