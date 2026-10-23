// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { latestMigrationDefinition } from '../test/migrations';
import { ContactProfileHeader, ContactProfileAction, ContactProfileTabs, revealSnapped } from '../components/ContactProfileHeader';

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
  it('draws each action as a round button with the symbol alone, its name kept for screen readers and as tooltip', () => {
    act(() => root.render(React.createElement(ContactProfileAction, { icon: React.createElement('svg'), label: 'Mensagem', onClick: vi.fn() })));
    const button = host.querySelector('button')!;
    expect(button.className).toBe('contact-profile-action ui-liquid');
    expect(button.getAttribute('title')).toBe('Mensagem');
    expect(button.querySelector('.contact-profile-action-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.querySelector('.contact-profile-action-label')?.textContent).toBe('Mensagem');
    // The owner's reference (2026-10-09): the iOS 26 contact card — 66px glass circles in one row,
    // no words under them; a button that cannot be used keeps its glass and dims its symbol.
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('--contact-action-size: clamp(54px, 16.9vw, 66px);');
    expect(css).toMatch(/#root \.contact-profile-action \{[^}]*width: var\(--contact-action-size\);[^}]*height: var\(--contact-action-size\);[^}]*border-radius: 50%;/);
    expect(css).toMatch(/\.contact-profile-actions \{[^}]*flex-wrap: nowrap;/);
    expect(css).toMatch(/\.contact-profile-action-label \{[^}]*clip: rect\(0 0 0 0\);/);
    expect(css).toContain('.contact-profile-action:disabled .contact-profile-action-icon { opacity: 0.38; }');
  });

  it('draws every tab as a glass circle, all on one line, the open one a blue disc', () => {
    // The owner, 2026-10-09: "todos botões de abas devem ficar assim, numa única linha".
    const css = readSource('src/components/contactProfile.css');
    expect(css).toMatch(/\.contact-profile-tabs > div \{[^}]*flex-wrap: nowrap;/);
    expect(css).toMatch(/#root \.contact-profile-tab \{[^}]*flex: 0 1 clamp\(54px, 16\.9vw, 66px\);[^}]*min-width: 44px;[^}]*aspect-ratio: 1;[^}]*border-radius: 50%;/);
    expect(css).toMatch(/#root \.contact-profile-tab\[aria-current="page"\] \{[^}]*color: #000000;[^}]*background: #1d9bf0;/);
    expect(css).toMatch(/\.contact-profile-tab-label \{[^}]*clip: rect\(0 0 0 0\);/);
    // The user's "Sobre" tab is for phones only: the computer shows it in the sidebar.
    expect(css).toContain('#root .contact-profile-tab--phone-only { display: none; }');
    const source = readSource('src/pages/ProfilePage.tsx');
    expect(source).toContain('contact-profile-tab ui-liquid');
    expect(source).toContain('<span className="contact-profile-tab-label">');
    expect(source).not.toContain('overflow-x-auto scrollbar-hide');
    expect(source).toContain("tab.phoneOnly && 'contact-profile-tab--phone-only'");
  });

  // A specialist's row (two actions and up to eight tabs) no longer fits a phone: past seven
  // circles it slides sideways inside the margin instead of cutting or shrinking under 44px.
  it('lets a row of eight or more circles slide sideways, every circle its full size', () => {
    const css = readSource('src/components/contactProfile.css');
    const rule = css.slice(css.indexOf('#root .contact-profile-tabs > div:has(> :nth-child(8)) {'));
    expect(rule).toContain('justify-content: safe center;');
    expect(rule).toContain('overflow-x: auto;');
    expect(rule).toContain('scroll-snap-type: x proximity;');
    expect(css).toContain('#root .contact-profile-tabs > div:has(> :nth-child(8))::-webkit-scrollbar { display: none; }');
    expect(css).toContain('#root .contact-profile-tabs > div:has(> :nth-child(8)) > * { flex-shrink: 0; scroll-snap-align: center; }');
    // The page clips sideways, so the row scrolls and the window never does.
    expect(css).toMatch(/\.contact-profile-page \{[^}]*overflow-x: clip;/);
    // On a computer the column holds nine or ten circles only shrunk, and a mouse cannot slide a
    // strip: past the eighth, from lg, the gap is the phone's 8px and the circles shrink to the
    // 44px floor before the row slides.
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\n  #root \.contact-profile-tabs > div:has\(> :nth-child\(8\)\) \{ gap: 8px; \}\n  #root \.contact-profile-tabs > div:has\(> :nth-child\(8\)\) > \* \{ flex-shrink: 1; \}\n\}/);
  });

  it('gives the profile ONE row of circles — the actions, then the tabs — and keeps share, CV and Jornada in the "…" menu', () => {
    // The owner, 2026-10-10: "ponha os botões de publicação, repost, sobre e jornada na fila de
    // círculos; remova partilhar (já existe nas opções) e meu CV (abaixo do botão de opções);
    // jornada também nas opções". One profile per person (2026-10-22): a listed specialist's
    // services, Shorts, reviews and menu join the same row after them.
    const profile = readSource('src/pages/ProfilePage.tsx');
    const actions = profile.slice(profile.indexOf('actionsLabel='), profile.indexOf('</ContactProfileHeader>'));
    expect(actions).toContain("actionsLabel={t('profileNavigation') || 'Conteúdo do perfil'}");
    expect(actions).toContain('{tabs.map((id) => {');
    expect(actions).toContain('const tab = PROFILE_TAB_VIEW[id];');
    for (const id of ['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviews', 'menu']) {
      expect(profile).toMatch(new RegExp(`^  ${id}: \\{ icon: [A-Z]\\w+, label: '\\w+', fallback: '[^']+'`, 'm'));
    }
    expect(profile).toContain("const tabs = specialistTabs(specialist, { isOwner: isOwnProfile });");
    expect(actions).not.toContain('icon={<Share');
    expect(actions).not.toContain('cvOption');
    expect(profile).not.toContain('<ContactProfileTabs');
    const options = profile.slice(profile.indexOf('options={<>'), profile.indexOf('actionsLabel='));
    expect(options).toContain('{cvOption}');
    expect(options).toContain("onClick={() => setActiveTab('journey')}");
    expect(options).toContain('onClick={() => setShowProfileShare(true)}');
    // A specialist's Agenda (the Hub's schedule) is in the menu too, for an owner with a page.
    expect(options).toContain("{ownPage && <button type=\"button\" onClick={() => navigate('/dashboard?section=schedule')}>");
    // The header renders that row as the sticky ContactProfileTabs, in its own place under the name.
    const header = readSource('src/components/ContactProfileHeader.tsx');
    expect(header).toContain('<ContactProfileTabs label={actionsLabel} className="contact-profile-tabs--actions">{actions}</ContactProfileTabs>');
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('.contact-profile-tabs--actions { margin: 22px auto 18px; }');
    expect(css).toMatch(/#root \.contact-profile-tabs \.contact-profile-action,\s*#root \.contact-profile-tabs \.contact-profile-action-wrap \{[^}]*flex: 0 1 clamp\(54px, 16\.9vw, 66px\);/);
    // A band you can see under the name and the circles: frosted, a shade above the black page.
    expect(css).toContain('background: rgba(38, 38, 41, 0.72);');
  });

  it('puts "Acompanhar", "Mensagem" and — for a listed specialist — "Reservar" in the row of circles', () => {
    const profile = readSource('src/pages/ProfilePage.tsx');
    // One follow relation, Acompanhar, drawn once: the specialist's page had a "Seguir" of its own.
    expect(profile.match(/<AccompanyButton /g)).toHaveLength(1);
    expect(profile).toContain('<AccompanyButton userId={profile.id} userName={profile.full_name} surface="profile" appearance="contact" />');
    expect(profile).not.toContain('FollowBusinessButton');
    const actions = profile.slice(profile.indexOf('actionsLabel='), profile.indexOf('</ContactProfileHeader>'));
    expect(actions).toMatch(/\{isSpecialist && specialist && \(\s*<ContactProfileAction icon=\{<Calendar \/>\}/);
    expect(actions).toContain("label={t('bookNow') || 'Marcar'} onClick={() => (sessionUser ? openBooking(specialist.id) : signIn())}");
    // The owner's own row: edit the profile, and the Hub while there is a page (dimmed when deactivated).
    expect(actions).toContain("<ContactProfileAction icon={<Pencil />} label={t('editProfile') || 'Editar perfil'} onClick={() => navigate('/profile/edit')} />");
    expect(actions).toContain("<ContactProfileAction icon={<LayoutDashboard />} label={t('hubOpenHub') || 'Hub Profissional'} disabled={hubDisabled} onClick={() => navigate('/dashboard')} />");
    const accompany = readSource('src/components/AccompanyButton.tsx');
    expect(accompany).toContain("if (appearance === 'contact') {");
    expect(accompany).toContain('className="contact-profile-action ui-liquid"');
    expect(accompany).toContain('<span className="contact-profile-action-label">');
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
    // The owner, 2026-10-09, with the iOS contact card scrolled: the toolbar (its side buttons,
    // and the name once the big one has gone) stays at the top, the TAB row stops right under it,
    // and the action circles scroll away with the name.
    expect(css).toContain('.contact-profile-toolbar {\n  position: sticky;\n  top: var(--contact-toolbar-top);');
    expect(css).toContain('.contact-profile-tabs {\n  position: sticky;');
    expect(css).toContain('  top: var(--contact-tabs-top);');
    expect(css).toContain('.contact-profile-actions {\n  position: static;');
    expect(css).toContain('--contact-toolbar-top: max(0px, calc(env(safe-area-inset-top) - 10px));');
    expect(css).toContain('--contact-tabs-top: calc(var(--contact-toolbar-top) + 62px);');
    expect(css).toContain('  .contact-profile-page { --contact-toolbar-top: calc(2rem + env(safe-area-inset-top)); }');
    // The frosted band shows only while condensed / stuck, and joins without a seam.
    expect(css).toContain('.contact-profile-toolbar[data-condensed="true"]::before { opacity: 1; }');
    expect(css).toContain('.contact-profile-tabs[data-stuck="true"]::before { opacity: 1; }');
    expect(css).toContain('.contact-profile-page[data-tabs-stuck="true"] .contact-profile-toolbar::before {');
    // Sticky needs the window to be the scroller: the page clips sideways without becoming a
    // scroll box (it is as tall as its content, so a box of its own never scrolled and nothing
    // in it ever stuck).
    expect(css).toMatch(/\.contact-profile-page \{[^}]*overflow-x: hidden;\s*overflow-x: clip;/);
    for (const file of ['src/pages/ProfilePage.tsx', 'src/components/ProfilePageSkeleton.tsx']) {
      const source = readSource(file);
      expect(source, file).toMatch(/"contact-profile-page min-h-screen"/);
      expect(source, file).not.toMatch(/contact-profile-page[^"]*overflow-y-auto/);
    }
    // With a real scroller the sidebar would pin too — and, taller than a screen, hide its
    // last cards. It scrolls with the page, as it always did in practice.
    expect(readSource('src/pages/ProfilePage.tsx')).not.toContain('lg:sticky lg:top-4');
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

  // One profile page for a member and a specialist alike (the owner, 2026-10-22): the specialist's
  // own page is gone, and the profile's header carries the seal, the category and the actions.
  it('is the one profile page, drawn with the shared contact header', () => {
    const source = readSource('src/pages/ProfilePage.tsx');
    expect(source).toContain('<ContactProfileHeader');
    // A Canvas-picked cartaz first (`resolveCanvasUrl(...entry, 'preview')`), then the uploaded
    // poster, then the avatar.
    expect(source).toContain("backgroundImage={(");
    expect(source).toContain("resolveCanvasUrl(");
    expect(source).toContain("'preview')) || profile.");
    // The sticky row of circles is the header row (actions + tabs, the owner 2026-10-10).
    expect(source).toMatch(/actionsLabel=\{t\('profileNavigation'\)/);
    expect(source).toContain("aria-current={shownTab === id ? 'page' : undefined}");
    // The seal: an admin's, or a verified specialist's; the subtitle: leadership, else the
    // listed specialist's first category, else the profession.
    expect(source).toContain("verified={profile.role === 'admin' || !!specialist?.is_verified}");
    expect(source).toContain('const headlineCategory = isSpecialist ? specialistCategories[0] ?? null : null;');
    expect(source).toContain("<p className=\"text-sm text-muted-foreground\">{t(headlineCategory) || headlineCategory}</p>");
    // The rating joins the toolbar's metrics in specialist mode, in the four-column grid.
    expect(source).toContain("isSpecialist && 'contact-profile-metrics-business'");
    expect(source).toContain("<span>{t('rating') || 'Avaliação'}</span>");
    // No link to the old page anywhere on the profile.
    expect(source).not.toContain('/specialists/');
    expect(source).not.toContain('specialistDashboard');
    expect(source).not.toContain('viewBusinessProfile');
  });

  // The cartaz is `position: fixed` inside the page element. A transformed ancestor becomes
  // the containing block of a fixed descendant, so the page's old `scale: 0.95 → 1` entrance
  // sized the poster to the scroll container (zoomed in), then released it to the viewport
  // when motion wrote `transform: none` (visibly shrinking) — the "opens zoomed, then shrinks"
  // bug. The page may fade in; it may never animate a transform (scale, x, y, rotate).
  it('fades the profile page in without a transform, so the fixed cartaz is never re-parented', () => {
    const source = readSource('src/pages/ProfilePage.tsx');
    const wrapper = source.match(/<motion\.div[^>]*contact-profile-page[^>]*>/)?.[0];
    expect(wrapper, 'page wrapper').toBeTruthy();
    const animated = [...wrapper!.matchAll(/(?:initial|animate|exit)=\{\{([^}]*)\}\}/g)].map((match) => match[1].trim());
    expect(animated.length, 'animated props').toBeGreaterThan(0);
    for (const props of animated) expect(props).toMatch(/^opacity: [\d.]+$/);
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

    // The fifth path, a specialist's public profile for a visitor with no session, carries them too.
    const publicProfile = latestMigrationDefinition(/create or replace function public\.public_specialist_profile\(/i, /\n\$\$;/);
    expect(publicProfile).toContain("'poster_url', p.poster_url");
    expect(publicProfile).toContain("'poster_background_id', p.poster_background_id");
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

  // A stand-in IntersectionObserver: records each observer so a test can say what the page did.
  function fakeObservers() {
    const made: Array<{ fire: (entry: Partial<IntersectionObserverEntry>) => void; target?: Element; disconnected: boolean }> = [];
    class FakeObserver {
      target?: Element;
      disconnected = false;
      constructor(private cb: IntersectionObserverCallback) {
        made.push(this as never);
      }
      fire(entry: Partial<IntersectionObserverEntry>) { this.cb([entry as IntersectionObserverEntry], this as never); }
      observe(target: Element) { this.target = target; }
      disconnect() { this.disconnected = true; }
      unobserve() {}
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    return made;
  }

  it('shows the name in the toolbar once the big one has scrolled under it, as the iOS card does', () => {
    const observers = fakeObservers();
    act(() => root.render(React.createElement(ContactProfileHeader, {
      name: 'Bento Kiala', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(),
      actions: null, children: null, toolbarContent: React.createElement('span', null, '12 Posts'),
    })));
    const toolbar = host.querySelector('.contact-profile-toolbar')!;
    const copy = toolbar.querySelector('.contact-profile-toolbar-title')!;
    expect(copy.textContent).toBe('Bento Kiala');
    expect(copy.getAttribute('aria-hidden')).toBe('true');
    expect(toolbar.hasAttribute('data-condensed')).toBe(false);
    // It watches the page's heading, the real name.
    const watcher = observers.find((o) => o.target === host.querySelector('h1'))!;
    expect(watcher).toBeTruthy();
    act(() => watcher.fire({ isIntersecting: false, boundingClientRect: { top: -120 } as DOMRectReadOnly }));
    expect(toolbar.getAttribute('data-condensed')).toBe('true');
    act(() => watcher.fire({ isIntersecting: true, boundingClientRect: { top: 300 } as DOMRectReadOnly }));
    expect(toolbar.hasAttribute('data-condensed')).toBe(false);
    vi.unstubAllGlobals();
  });

  it('marks the tab row, and the page, as stuck while the row is held under the toolbar', () => {
    const observers = fakeObservers();
    const page = document.createElement('div');
    page.className = 'contact-profile-page';
    host.appendChild(page);
    const pageRoot = createRoot(page);
    act(() => pageRoot.render(React.createElement(ContactProfileTabs, {
      label: 'Conteúdo do perfil',
      children: React.createElement('button', { type: 'button', 'aria-label': 'Publicações', 'aria-current': 'page' }),
    })));
    const nav = page.querySelector('nav')!;
    expect(nav.getAttribute('aria-label')).toBe('Conteúdo do perfil');
    expect(nav.className).toBe('contact-profile-tabs');
    const mark = page.querySelector('.contact-profile-tabs-mark')!;
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    const watcher = observers.find((o) => o.target === mark)!;
    act(() => watcher.fire({ isIntersecting: false, boundingClientRect: { top: -40 } as DOMRectReadOnly }));
    expect(nav.getAttribute('data-stuck')).toBe('true');
    expect(page.dataset.tabsStuck).toBe('true');
    act(() => watcher.fire({ isIntersecting: true, boundingClientRect: { top: 400 } as DOMRectReadOnly }));
    expect(nav.hasAttribute('data-stuck')).toBe(false);
    expect(page.dataset.tabsStuck).toBeUndefined();
    act(() => watcher.fire({ isIntersecting: false, boundingClientRect: { top: -40 } as DOMRectReadOnly }));
    act(() => pageRoot.unmount());
    expect(page.dataset.tabsStuck).toBeUndefined();
    vi.unstubAllGlobals();
  });

  // jsdom lays nothing out: a sliding row is given the phone's geometry the harness measured at
  // 390px — 382px wide at x=4, 65.9px circles 12.87px apart — and a scrollLeft it can move.
  const CIRCLE = 65.9;
  const PITCH = CIRCLE + 12.87;
  /** The scroll that rests the row with its `index`-th circle centred (the only places it rests). */
  const rest = (index: number) => 4 + CIRCLE / 2 + index * PITCH - 195;
  function phoneRow(row: HTMLElement) {
    let scrollLeft = 0;
    Object.defineProperty(row, 'scrollLeft', { configurable: true, get: () => scrollLeft, set: (value: number) => { scrollLeft = Math.max(0, value); } });
    Object.defineProperty(row, 'clientWidth', { configurable: true, get: () => 382 });
    Object.defineProperty(row, 'scrollWidth', { configurable: true, get: () => row.children.length * PITCH - 12.87 });
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this === row) return { left: 4, right: 386, width: 382 } as DOMRect;
      if (this.parentElement !== row) return original.call(this);
      if (this.hasAttribute('hidden')) return { left: 0, right: 0, width: 0 } as DOMRect;
      const left = 4 + [...row.children].indexOf(this) * PITCH - row.scrollLeft;
      return { left, right: left + CIRCLE, width: CIRCLE } as DOMRect;
    };
    return () => { Element.prototype.getBoundingClientRect = original; };
  }

  it('slides a snapping row to the rest position that shows a circle whole, and leaves a visible one be', () => {
    const row = document.createElement('div');
    for (let index = 0; index < 10; index++) row.appendChild(document.createElement('button'));
    const restore = phoneRow(row);
    // The sixth circle (397.8–463.7) is past the row's end (386): the nearest rest that shows it
    // has the fourth centred — the sixth flush at the end, the second whole at the start.
    revealSnapped(row, row.children[5] as HTMLElement);
    expect(row.scrollLeft).toBeCloseTo(rest(3), 1);
    // Whole already: nothing moves.
    revealSnapped(row, row.children[3] as HTMLElement);
    expect(row.scrollLeft).toBeCloseTo(rest(3), 1);
    // The eighth, from there: the sixth centred shows it.
    revealSnapped(row, row.children[7] as HTMLElement);
    expect(row.scrollLeft).toBeCloseTo(rest(5), 1);
    // Back to the first: the row returns to its start.
    revealSnapped(row, row.children[0] as HTMLElement);
    expect(row.scrollLeft).toBe(0);
    // A circle that is not drawn (the computer hides "Sobre") asks for nothing.
    row.children[9].setAttribute('hidden', '');
    revealSnapped(row, row.children[9] as HTMLElement);
    expect(row.scrollLeft).toBe(0);
    // A row that fits (five circles, 381px) never moves.
    while (row.children.length > 5) row.lastElementChild!.remove();
    revealSnapped(row, row.children[4] as HTMLElement);
    expect(row.scrollLeft).toBe(0);
    restore();
  });

  it('keeps the open circle on a sliding row\'s first screen as circles arrive and as the open one changes, never touching the page', async () => {
    fakeObservers();
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    const page = document.createElement('div');
    page.className = 'contact-profile-page';
    host.appendChild(page);
    const pageRoot = createRoot(page);
    const circles = (count: number, open: number) => Array.from({ length: count }, (_, index) =>
      React.createElement('button', { key: index, type: 'button', 'aria-current': index === open ? 'page' : undefined }));
    const render = (count: number, open: number) => act(async () => {
      pageRoot.render(React.createElement(ContactProfileTabs, { label: 'Conteúdo do perfil', children: circles(count, open) }));
    });
    const delivered = () => new Promise((resolve) => setTimeout(resolve, 0)); // a MutationObserver reports on a microtask
    await render(6, 3);
    const row = page.querySelector<HTMLElement>('.contact-profile-tabs > div')!;
    const restore = phoneRow(row);
    // The specialist's circles arrive, the owner's open Jornada sixth among them: the row slides to show it.
    await render(10, 5);
    await delivered();
    expect(row.scrollLeft).toBeCloseTo(rest(3), 1);
    // A deep link opens Serviços, the eighth.
    await render(10, 7);
    await delivered();
    expect(row.scrollLeft).toBeCloseTo(rest(5), 1);
    // The person taps a circle that is on screen: nothing moves.
    await render(10, 4);
    await delivered();
    expect(row.scrollLeft).toBeCloseTo(rest(5), 1);
    expect(intoView).not.toHaveBeenCalled();
    act(() => pageRoot.unmount());
    restore();
    vi.unstubAllGlobals();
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
