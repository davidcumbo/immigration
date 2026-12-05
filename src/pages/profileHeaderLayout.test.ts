// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { latestMigrationDefinition } from '../test/migrations';
import { ACCOMPANY_THANKS_MS, ContactProfileHeader, ContactProfileAction, type AvatarAccompany } from '../components/ContactProfileHeader';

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
    expect(css).toContain('--contact-action-size: clamp(48px, 13.6vw, 56px);');
    expect(css).toMatch(/#root \.contact-profile-action \{[^}]*width: var\(--contact-action-size\);[^}]*height: var\(--contact-action-size\);[^}]*border-radius: 50%;/);
    expect(css).toMatch(/\.contact-profile-actions \{[^}]*flex-wrap: nowrap;/);
    expect(css).toMatch(/\.contact-profile-action-label \{[^}]*clip: rect\(0 0 0 0\);/);
    expect(css).toContain('.contact-profile-action:disabled .contact-profile-action-icon { opacity: 0.38; }');
  });

  it('draws every tab as a glass circle, all on one line, the open one a blue disc', () => {
    // The owner, 2026-10-09: "todos botões de abas devem ficar assim, numa única linha".
    const css = readSource('src/components/contactProfile.css');
    expect(css).toMatch(/\.contact-profile-tabs > div \{[^}]*flex-wrap: nowrap;/);
    expect(css).toContain('--contact-row-size: clamp(48px, 13.6vw, 56px);');
    expect(css).toMatch(/#root \.contact-profile-tab \{[^}]*flex: 0 1 var\(--contact-row-size\);[^}]*min-width: 44px;[^}]*aspect-ratio: 1;[^}]*border-radius: 50%;/);
    expect(css).toMatch(/#root \.contact-profile-tab\[aria-current="page"\] \{[^}]*color: #000000;[^}]*background: var\(--color-accent\);/);
    expect(css).toMatch(/\.contact-profile-tab-label \{[^}]*clip: rect\(0 0 0 0\);/);
    const source = readSource('src/pages/ProfilePage.tsx');
    expect(source).toContain('className="contact-profile-tab ui-liquid"');
    expect(source).toContain('<span className="contact-profile-tab-label">');
    expect(source).not.toContain('overflow-x-auto scrollbar-hide');
    // The user's "Sobre" tab is for phones only: the computer shows it in the sidebar, so there it
    // is neither a circle nor an entry in the "…" menu.
    expect(source).toContain('profileRow(wide ? tabs.filter((id) => !PROFILE_TAB_VIEW[id].phoneOnly) : tabs, {');
  });

  // Five circles at most (the owner, 2026-10-24: "apenas 5 botões círculos … os outros nos 3
  // pontinhos"): the row always fits, so it never slides; what does not fit opens from the "…" menu.
  it('holds five circles at most — the actions, then the tabs that earn a place — and never slides', () => {
    const profile = readSource('src/pages/ProfilePage.tsx');
    expect(profile).toContain('const { row: rowTabs, menu: menuTabs } = profileRow(');
    expect(profile).toMatch(/profileRow\([^;]*\{\s*actions: rowActions\.length,\s*isOwner: isOwnProfile,\s*isSpecialist,\s*open: shownTab,\s*\}\);/);
    const css = readSource('src/components/contactProfile.css');
    expect(css).not.toContain(':nth-child(8)');
    expect(css).not.toContain('scroll-snap');
    // The page still clips sideways, so nothing in it can make the window slide.
    expect(css).toMatch(/\.contact-profile-page \{[^}]*overflow-x: clip;/);
    // Nothing moves the row any more: it has no hidden circle to bring into view.
    const header = readSource('src/components/ContactProfileHeader.tsx');
    expect(header).not.toContain('scrollLeft');
    expect(header).not.toContain('MutationObserver');
  });

  it('gives the profile ONE row of circles — the actions, then the tabs that earn a place — and keeps every other tab, share and CV in the "…" menu', () => {
    // The owner, 2026-10-10: "ponha os botões de publicação, repost, sobre e jornada na fila de
    // círculos; remova partilhar (já existe nas opções) e meu CV (abaixo do botão de opções)". One
    // profile per person (2026-10-22): a listed specialist's services, Shorts, reviews and menu
    // join the same tabs. Five circles at most (2026-10-24): the tabs past them open from the menu.
    const profile = readSource('src/pages/ProfilePage.tsx');
    const actions = profile.slice(profile.indexOf('actionsLabel='), profile.indexOf('</ContactProfileHeader>'));
    expect(actions).toContain("actionsLabel={t('profileNavigation') || 'Conteúdo do perfil'}");
    expect(actions).toContain('{rowActions}');
    expect(actions).toContain('{rowTabs.map((id) => {');
    expect(actions).toContain('const tab = PROFILE_TAB_VIEW[id];');
    for (const id of ['posts', 'about', 'reposts', 'journey', 'services', 'shorts', 'reviews', 'menu']) {
      expect(profile).toMatch(new RegExp(`^  ${id}: \\{ icon: [A-Z]\\w+, label: '\\w+', fallback: '[^']+'`, 'm'));
    }
    expect(profile).toContain("const tabs = specialistTabs(specialist, { isOwner: isOwnProfile });");
    expect(actions).not.toContain('icon={<Share');
    expect(actions).not.toContain('cvOption');
    expect(profile).not.toContain('<ContactProfileTabs');
    const options = profile.slice(profile.indexOf('options={<>'), profile.indexOf('actionsLabel='));
    expect(options).toContain('{menuTabs.map((id) => {');
    expect(options).toContain('<button key={id} type="button" onClick={() => setActiveTab(id)}><tab.icon size={18} />{t(tab.label) || tab.fallback}</button>');
    // No tab is written into the menu by hand: each one is a circle or a menu entry, never both.
    expect(options).not.toMatch(/setActiveTab\('/);
    expect(options).toContain('{cvOption}');
    expect(options).toContain('onClick={() => setShowProfileShare(true)}');
    // A specialist's Agenda (the Hub's schedule) is in the menu too, for an owner with a page.
    expect(options).toContain("{ownPage && <button type=\"button\" onClick={() => navigate('/dashboard?section=schedule')}>");
    // The header renders that row as ContactProfileTabs, under the name, docking on the toolbar.
    const header = readSource('src/components/ContactProfileHeader.tsx');
    expect(header).toContain('<ContactProfileTabs label={actionsLabel} className="contact-profile-tabs--actions" dockOn={toolbar} openKey={openTab}>{actions}</ContactProfileTabs>');
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('.contact-profile-tabs--actions { margin: 22px auto 18px; }');
    expect(css).toMatch(/#root \.contact-profile-tabs \.contact-profile-action \{[^}]*flex: 0 1 var\(--contact-row-size\);/);
    // The band behind the toolbar's line is transparent glass — the liquid veil, blurred — not a
    // dark band (the owner, 2026-10-24: "glass transparente e não escuro").
    const band = css.slice(css.indexOf('.contact-profile-toolbar::before {'), css.indexOf('.contact-profile-toolbar[data-condensed="true"]::before'));
    expect(band).toContain('background: var(--lg-veil);');
    expect(band).toContain('backdrop-filter: blur(var(--lg-blur)) saturate(var(--lg-sat));');
    expect(css).not.toContain('rgba(38, 38, 41, 0.72)');
  });

  // A visitor (the owner, 2026-10-24): accompanying is a tap on the person's photo, "Mensagem" is
  // the circle under the "…" button, and only "Reservar" — a listed specialist's — is a row action.
  it('a visitor accompanies from the avatar, writes from under "…", and books from the row', () => {
    const profile = readSource('src/pages/ProfilePage.tsx');
    expect(profile).not.toContain('<AccompanyButton');
    expect(profile).not.toContain('FollowBusinessButton');
    expect(profile).toContain('accompany={avatarAccompany}');
    const avatar = profile.slice(profile.indexOf('const avatarAccompany'), profile.indexOf('// Five circles at most'));
    expect(avatar).toContain('sessionUser && !isOwnProfile ? {');
    expect(avatar).toContain('on: accompanyRel.isAccompanying,');
    expect(avatar).toContain("thanks: t('accompanyThanks') || 'Obrigado por acompanhar-me!',");
    expect(avatar).toContain(".catch(() => addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error'));");
    expect(profile).toMatch(/sideAction=\{!isOwnProfile && \(\s*<button type="button" className="contact-profile-control ui-liquid" onClick=\{openConversation\}/);
    expect(profile).toContain('optionsAside={(visitsCount > 0 || visitCountryCodes.length > 0)');
    expect(profile).toContain('<ProfileVisitProofStack');
    expect(profile).toContain('countryCodes={visitCountryCodes}');
    expect(profile).toContain('visitCount={visitsCount}');
    // Visitas count left the header metrics — only the number under the country-flag stack.
    expect(profile).not.toMatch(/toolbarContent=\{[\s\S]*?setActiveTab\('visits'\)/);
    const header = readSource('src/components/ContactProfileHeader.tsx');
    expect(header).toContain('optionsAside');
    expect(header).toContain('contact-profile-toolbar-start');
    expect(header.indexOf('{optionsAside}')).toBeGreaterThan(header.indexOf('contact-profile-toolbar-start'));
    expect(header.indexOf('{optionsAside}')).toBeLessThan(header.indexOf('contact-profile-options'));
    expect(readSource('src/components/contactProfile.css')).toContain('.contact-profile-visit-proof');
    expect(readSource('src/components/contactProfile.css')).toContain('top: calc(var(--contact-control) + 6px)');
    expect(readSource('src/components/contactProfile.css')).toContain('.contact-profile-visit-proof-more');
    expect(readSource('src/components/contactProfile.css')).toContain('.contact-profile-visit-proof-count');
    const stack = readSource('src/components/profile/ProfileVisitProofStack.tsx');
    expect(stack).toContain('setExpanded(true)');
    expect(stack).toContain('contact-profile-visit-proof-count');
    expect(stack).toContain('showCount');
    expect(stack).toContain('showPlus || expanded');
    expect(stack).toContain('contact-profile-tabs--actions');
    expect(stack).toContain('CountryFlag');
    expect(stack).toContain('avatarXs');
    expect(stack).toContain('visitCountryCodesFromKey');
    expect(stack).not.toContain('ProfileVisitProofFace');
    expect(stack).not.toContain('fetchProfileVisitProof');
    // The actions are one list, so the five-circle rule counts exactly what is drawn.
    const actions = profile.slice(profile.indexOf('const rowActions = '), profile.indexOf('const { row: rowTabs'));
    expect(actions).toMatch(/isSpecialist && specialist && \(\s*<ContactProfileAction key="book" icon=\{<Calendar \/>\}/);
    expect(actions).toContain("label={t('bookNow') || 'Marcar'} onClick={() => (sessionUser ? openBooking(specialist.id) : signIn())}");
    expect(actions).not.toContain('key="message"');
    // The owner's own row has no actions (the owner, 2026-10-24): "Editar perfil" and the Hub (dimmed
    // when the page is deactivated) open from the "…" menu, and the row is all tabs.
    expect(actions).toContain('const rowActions = (isOwnProfile\n    ? []');
    const options = profile.slice(profile.indexOf('options={<>'), profile.indexOf('actionsLabel='));
    expect(options).toContain("<button type=\"button\" onClick={() => navigate('/profile/edit')}><Pencil size={18} />{t('editProfile') || 'Editar perfil'}</button>");
    expect(options).toContain("{ownPage && <button type=\"button\" disabled={hubDisabled} onClick={() => navigate('/dashboard')}><LayoutDashboard size={18} />{t('hubOpenHub') || 'Hub Profissional'}</button>}");
    // A missing session or page leaves no empty slot behind to be counted.
    expect(actions).toContain(']).filter(Boolean);');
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
    // Scrolled (the owner, 2026-10-24): the toolbar — Back and "…" — stays at the top, and the row
    // of circles docks ON its line, centred on those controls; the name scrolls away with the page.
    expect(css).toContain('.contact-profile-toolbar {\n  position: sticky;\n  top: var(--contact-toolbar-top);');
    expect(css).toContain('.contact-profile-tabs {\n  position: sticky;');
    expect(css).toContain('  top: var(--contact-tabs-top);');
    expect(css).toContain('.contact-profile-actions {\n  position: static;');
    expect(css).toContain('--contact-toolbar-top: max(0px, calc(env(safe-area-inset-top) - 10px));');
    expect(css).toContain('--contact-tabs-top: calc(var(--contact-toolbar-top) + var(--contact-toolbar-pad) + (var(--contact-control) - var(--contact-row-size)) / 2);');
    expect(css).toContain('  .contact-profile-page { --contact-toolbar-top: calc(2rem + env(safe-area-inset-top)); }');
    // Docked, the row sits over the toolbar's glass, and its empty sides let Back and "…" through.
    expect(css).toMatch(/\.contact-profile-tabs \{[^}]*z-index: 61;[^}]*pointer-events: none;/);
    expect(css).toContain('.contact-profile-tabs > div > * { pointer-events: auto; }');
    expect(css).toContain('.contact-profile-toolbar[data-menu-open="true"] { z-index: 62; }');
    // The glass band shows only once the name has gone; the counts leave the line, "Mensagem" stays.
    expect(css).toContain('.contact-profile-toolbar[data-condensed="true"]::before { opacity: 1; }');
    expect(css).toContain('.contact-profile-toolbar[data-condensed="true"] .contact-profile-toolbar-content {');
    expect(css).not.toMatch(/data-condensed="true"\][^{]*contact-profile-side-action/);
    // Changing tabs while docked: the content never shortens the page under the row.
    expect(css).toContain('.contact-profile-tab-content { min-height: 100dvh; }');
    expect(css).not.toContain('data-stuck');
    expect(css).not.toContain('contact-profile-toolbar-title');
    // Back and "…" are true circles: they never give width to the counts between them.
    expect(css).toMatch(/#root \.contact-profile-control \{[^}]*flex: 0 0 auto;[^}]*width: var\(--contact-control\);[^}]*height: var\(--contact-control\);[^}]*aspect-ratio: 1;/);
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
    // On a computer the column is as wide as a post card (the owner, 2026-10-24).
    expect(css).toContain('.contact-profile-columns > main { width: 100%; max-width: 480px; justify-self: center; }');
    expect(readSource('src/components/PostCard.tsx')).toContain('lg:max-w-[480px]');
    expect(css).toContain('--profile-card-radius: 12px');
    expect(css).toContain('#root .contact-profile-columns > main .bg-surface');
    expect(css).toContain('@supports not ((backdrop-filter: blur(1px))');
    expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(css).toContain('@media (max-width: 767px)');
    expect(css).toContain('.contact-profile-poster { left: 0; width: 100vw; }');
    expect(css).toContain('@media (min-width: 768px)');
    expect(css).toContain('.contact-profile-sidebar {');
  });

  // The cartaz's sides end clean (the owner, 2026-10-24: "remova o gradiente que está nas laterais
  // do container do perfil"): no side fade on any width; only the bottom shade that keeps the name
  // legible stays.
  it('draws no gradient on the sides of the profile', () => {
    const css = readSource('src/components/contactProfile.css');
    expect(css).not.toContain('.contact-profile-poster::before');
    expect(css).not.toMatch(/linear-gradient\(\s*to (left|right)/);
    expect(css).toContain('.contact-profile-poster::after {');
  });

  // One profile page for a member and a specialist alike (the owner, 2026-10-22): the specialist's
  // own page is gone, and the profile's header carries the seal, the category and the actions.
  it('is the one profile page, drawn with the shared contact header', () => {
    const source = readSource('src/pages/ProfilePage.tsx');
    expect(source).toContain('<ContactProfileHeader');
    // A Canvas-picked cartaz first (`resolveCanvasUrl(...entry, 'preview')`), then the uploaded poster.
    expect(source).toContain("backgroundImage={(");
    expect(source).toContain("resolveCanvasUrl(");
    expect(source).toContain("'preview')) || profile.");
    // The sticky row of circles is the header row (actions + tabs, the owner 2026-10-10).
    expect(source).toMatch(/actionsLabel=\{t\('profileNavigation'\)/);
    expect(source).toContain("aria-current={shownTab === id ? 'page' : undefined}");
    // The seal: blue for an admin or a verified specialist, grey for a listed specialist not yet
    // verified (the owner, 2026-10-24), none for a member; the subtitle: leadership, else the
    // listed specialist's first category, else the profession.
    expect(source).toContain('seal={profileSeal}');
    expect(source).toMatch(/const profileSeal = profile\.role === 'admin' \|\| specialist\?\.is_verified\s*\? \{ verified: true, label: t\('verified'\) \|\| 'Verificado' \}\s*: isSpecialist\s*\? \{ verified: false, label: t\('notVerifiedYet'\) \|\| 'Ainda não verificado' \}\s*: undefined;/);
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
    const wrapper = source.match(/<motion\.div[\s\S]*?contact-profile-page[^>]*>/)?.[0]
      ?? source.match(/<motion\.div[^>]*contact-profile-page[\s\S]*?>/)?.[0];
    expect(wrapper, 'page wrapper').toBeTruthy();
    expect(wrapper).toContain('data-motion="off"');
    const animated = [...wrapper!.matchAll(/(?:initial|animate|exit)=\{\{([^}]*)\}\}/g)].map((match) => match[1].trim());
    expect(animated.length, 'animated props').toBeGreaterThan(0);
    for (const props of animated) expect(props).toMatch(/^opacity: [\d.]+$/);
    // Tab panes also fade — no spring bounce on open or tab change.
    expect(source).not.toMatch(/shownTab[\s\S]{0,200}type:\s*'spring'/);
  });

  it('keeps the verification seal above the avatar face so it is not cut by the photo', () => {
    const css = readSource('src/components/contactProfile.css');
    expect(css).toMatch(/\.contact-profile-verified \{[^}]*z-index:\s*5;/);
    expect(css).toMatch(/\.contact-profile-avatar \{[^}]*overflow:\s*visible;/);
    // Sequence cover clip must not live on identity (that forced overflow-y clip on the seal).
    expect(css).not.toMatch(/\.contact-profile-identity:has\(\.profile-story-sequence\)[\s\S]*?overflow-x:\s*clip/);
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
    // The "…" menu floats over the page: the darker floating variant, so its words stay sharp.
    expect(source).toContain('className="contact-profile-options-panel ui-liquid ui-liquid--float"');
    expect(source).toContain('className="contact-profile-control ui-liquid"');
    expect(source).toContain('className="contact-profile-action ui-liquid"');
    // Avatar keeps liquid glass only when there is no live story; a live ring replaces it.
    expect(source).toContain("ring === 'none' ? 'ui-liquid' : 'contact-profile-avatar--live-story'");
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

  it('condenses once the name has gone under the toolbar, and never repeats the name there', () => {
    const observers = fakeObservers();
    act(() => root.render(React.createElement(ContactProfileHeader, {
      name: 'Bento Kiala', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(),
      actions: null, children: null, toolbarContent: React.createElement('span', null, '12 Posts'),
    })));
    const toolbar = host.querySelector('.contact-profile-toolbar')!;
    // The name scrolls away with the page (the owner, 2026-10-24): the toolbar holds no copy of it.
    expect(toolbar.textContent).not.toContain('Bento Kiala');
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

  // jsdom lays nothing out: the row is given the phone's geometry (390px) — a 382 × 58 toolbar
  // with 10px/4px padding and 38px controls, five 53px circles 12.9px apart, docking 2.5px from
  // the top with a 22px top margin — and the mark above it a position the test moves.
  it('docks the row on the toolbar\'s line as the page scrolls: it shrinks with the scroll, in one transform, and carries none at rest', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const flush = () => act(() => { while (frames.length) frames.shift()!(0); });
    const circles = Array.from({ length: 5 }, (_, index) => React.createElement('button', { key: index, type: 'button' }));
    act(() => root.render(React.createElement(ContactProfileHeader, {
      name: 'Bento Kiala', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(),
      actions: circles, actionsLabel: 'Conteúdo do perfil', children: null,
    })));
    const bar = host.querySelector<HTMLElement>('.contact-profile-toolbar')!;
    const row = host.querySelector<HTMLElement>('nav.contact-profile-tabs')!;
    const strip = row.firstElementChild as HTMLElement;
    const mark = host.querySelector<HTMLElement>('.contact-profile-tabs-mark')!;
    bar.style.padding = '10px 4px';
    Object.defineProperty(bar, 'clientHeight', { configurable: true, value: 58 });
    Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 382 });
    row.style.top = '2.5px';
    row.style.marginTop = '22px';
    [...strip.children].forEach((circle, index) => {
      Object.defineProperty(circle, 'offsetHeight', { configurable: true, value: 53 });
      Object.defineProperty(circle, 'offsetWidth', { configurable: true, value: 53 });
      Object.defineProperty(circle, 'offsetLeft', { configurable: true, value: 32.7 + index * 65.9 });
    });
    let markTop = 600;
    mark.getBoundingClientRect = () => ({ top: markTop } as DOMRect);
    act(() => { window.dispatchEvent(new Event('resize')); });
    flush();
    // At rest, far below the toolbar: no transform at all.
    expect(strip.style.transform).toBe('');
    // Three scroll events in one frame ask for one frame.
    markTop = 2.5 - 22 + 28; // 28px before docking: half the approach
    act(() => { for (let event = 0; event < 3; event++) window.dispatchEvent(new Event('scroll')); });
    expect(frames).toHaveLength(1);
    flush();
    const docked = 38 / 53;
    expect(strip.style.transform).toBe('scale(' + (1 - 0.5 * (1 - docked)).toFixed(4) + ')');
    // Docked, and the page scrolled on: the circles are the toolbar's 38px controls.
    markTop = -300;
    act(() => { window.dispatchEvent(new Event('scroll')); });
    flush();
    expect(strip.style.transform).toBe('scale(' + docked.toFixed(4) + ')');
    // Back at the top: back to rest.
    markTop = 600;
    act(() => { window.dispatchEvent(new Event('scroll')); });
    flush();
    expect(strip.style.transform).toBe('');
    // Gone: the page no longer asks it anything.
    act(() => root.render(React.createElement('div')));
    act(() => { window.dispatchEvent(new Event('scroll')); });
    expect(frames).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  // The owner, 2026-10-24: tapping a docked circle must move nothing — the row stays docked and
  // the page never jumps back to the avatar.
  it('keeps the row docked when a tab opens from it, and moves nothing when it opens from the top', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    let scrollY = 900;
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
    const draw = (openTab: string) => act(() => root.render(React.createElement(ContactProfileHeader, {
      name: 'Bento Kiala', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(), openTab,
      actions: React.createElement('button', { type: 'button' }), actionsLabel: 'Conteúdo do perfil', children: null,
    })));
    draw('posts');
    const row = host.querySelector<HTMLElement>('nav.contact-profile-tabs')!;
    row.style.top = '2.5px';
    row.style.marginTop = '22px';
    host.querySelector<HTMLElement>('.contact-profile-tabs-mark')!.getBoundingClientRect = () => ({ top: -300 } as DOMRect);
    expect(scrollTo).not.toHaveBeenCalled();
    // Docked (the row docks at 900 - 300 + 22 - 2.5 = 619.5, the next whole pixel): the new tab starts there, under the row.
    draw('services');
    expect(scrollTo).toHaveBeenCalledWith({ top: 620, behavior: 'instant' });
    // Above the docking point nothing scrolls.
    scrollTo.mockClear();
    scrollY = 100;
    host.querySelector<HTMLElement>('.contact-profile-tabs-mark')!.getBoundingClientRect = () => ({ top: 500 } as DOMRect);
    draw('reviews');
    expect(scrollTo).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, 'scrollY');
    vi.unstubAllGlobals();
  });

  describe('the avatar is the Acompanhar button (the owner, 2026-10-24)', () => {
    const accompany = (overrides: Partial<AvatarAccompany> = {}): AvatarAccompany => ({
      on: false, busy: false, label: 'Acompanhar Ana Silva', thanks: 'Obrigado por acompanhar-me!', farewell: 'Volte quando puder!', onToggle: vi.fn(), ...overrides,
    });
    const draw = (props?: AvatarAccompany) => act(() => root.render(React.createElement(ContactProfileHeader, {
      name: 'Ana Silva', backLabel: 'Voltar', optionsLabel: 'Opções', onBack: vi.fn(), actions: null, children: null, accompany: props,
    })));
    const avatar = () => host.querySelector<HTMLElement>('.contact-profile-avatar')!;

    it('a tap starts it: a gear turns once, the ring stays blue glass, the thanks play and leave on their own', () => {
      vi.useFakeTimers();
      const onToggle = vi.fn();
      draw(accompany({ onToggle }));
      expect(avatar().tagName).toBe('BUTTON');
      expect(avatar().className).toBe('contact-profile-avatar ui-liquid');
      expect(avatar().getAttribute('aria-pressed')).toBe('false');
      expect(avatar().getAttribute('aria-label')).toBe('Acompanhar Ana Silva');
      act(() => avatar().click());
      expect(onToggle).toHaveBeenCalledTimes(1);
      // The relationship answers at once (optimistically).
      draw(accompany({ onToggle, on: true, label: 'Deixar de acompanhar Ana Silva' }));
      expect(avatar().className).toBe('contact-profile-avatar ui-liquid contact-profile-avatar--on');
      expect(avatar().getAttribute('aria-pressed')).toBe('true');
      expect(avatar().querySelector('.contact-profile-gear')).not.toBeNull();
      const thanks = host.querySelector<HTMLElement>('.contact-profile-thanks')!;
      expect(thanks.textContent).toBe('Obrigado por acompanhar-me!');
      expect(thanks.getAttribute('role')).toBe('status');
      expect(thanks.style.animationDuration).toBe(ACCOMPANY_THANKS_MS + 'ms');
      act(() => { vi.advanceTimersByTime(ACCOMPANY_THANKS_MS - 1); });
      expect(host.querySelector('.contact-profile-thanks')).not.toBeNull();
      act(() => { vi.advanceTimersByTime(1); });
      expect(host.querySelector('.contact-profile-thanks')).toBeNull();
      // The gear only turns (the owner: "não permanece engrenagem"); the blue ring is what stays.
      expect(avatar().querySelector('.contact-profile-gear')).toBeNull();
      expect(avatar().className).toBe('contact-profile-avatar ui-liquid contact-profile-avatar--on');
      expect(avatar().querySelector('.contact-profile-avatar-tint')).not.toBeNull();
      vi.useRealTimers();
    });

    // The owner, 2026-10-24: the moment plays when stopping too, saying "Volte quando puder!".
    it('the next tap stops it with the same moment and "Volte quando puder!"; arriving already accompanied plays nothing', () => {
      vi.useFakeTimers();
      const onToggle = vi.fn();
      draw(accompany({ onToggle, on: true, label: 'Deixar de acompanhar Ana Silva' }));
      expect(host.querySelector('.contact-profile-thanks')).toBeNull();
      expect(host.querySelector('.contact-profile-gear')).toBeNull();
      act(() => avatar().click());
      expect(onToggle).toHaveBeenCalledTimes(1);
      draw(accompany({ onToggle }));
      expect(avatar().className).toBe('contact-profile-avatar ui-liquid');
      expect(host.querySelector('.contact-profile-thanks')!.textContent).toBe('Volte quando puder!');
      expect(host.querySelector('.contact-profile-gear')).not.toBeNull();
      act(() => { vi.advanceTimersByTime(ACCOMPANY_THANKS_MS); });
      expect(host.querySelector('.contact-profile-thanks')).toBeNull();
      vi.useRealTimers();
    });

    it('a change the server refuses (the relationship falls back) ends the moment at once', () => {
      const onToggle = vi.fn();
      draw(accompany({ onToggle }));
      act(() => avatar().click());
      draw(accompany({ onToggle, on: true }));
      expect(host.querySelector('.contact-profile-thanks')).not.toBeNull();
      draw(accompany({ onToggle }));
      expect(host.querySelector('.contact-profile-thanks')).toBeNull();
      expect(host.querySelector('.contact-profile-gear')).toBeNull();
    });

    it('a tap while a change is on its way does nothing', () => {
      const onToggle = vi.fn();
      draw(accompany({ onToggle, busy: true }));
      expect(avatar().getAttribute('aria-busy')).toBe('true');
      act(() => avatar().click());
      expect(onToggle).not.toHaveBeenCalled();
      expect(host.querySelector('.contact-profile-thanks')).toBeNull();
    });

    it('without it (your own profile, a visitor with no session) the photo is no button', () => {
      draw();
      expect(avatar().tagName).toBe('DIV');
      expect(avatar().querySelector('.contact-profile-gear')).toBeNull();
    });

    it('the motion is the light kind: transforms and opacity, no glow, timed by the one constant', () => {
      const css = readSource('src/components/contactProfile.css');
      // The ring's HIMMIH blue fades in by opacity (the compositor's work), between the glass and its rim.
      expect(css).toMatch(/\.contact-profile-avatar-tint \{[^}]*z-index: -1;[^}]*background: color-mix\(in srgb, var\(--color-accent\) 85%, transparent\);[^}]*opacity: 0;[^}]*transition: opacity 0\.6s ease;/);
      expect(css).toContain('.contact-profile-avatar--on .contact-profile-avatar-tint { opacity: 1; }');
      // The gear turns once and fades — a transform and opacity animation, hidden by default.
      expect(css).toMatch(/\.contact-profile-gear \{[^}]*opacity: 0;[^}]*animation: contact-profile-gear-turn 1\.5s cubic-bezier\(0\.22, 1, 0\.36, 1\) both;/);
      const turnStart = css.indexOf('@keyframes contact-profile-gear-turn');
      const turn = css.slice(turnStart, css.indexOf('}\n}', turnStart) + 1);
      expect(turn).toContain('0% { opacity: 0; transform: rotate(-150deg) scale(0.94); }');
      expect(turn).toContain('100% { opacity: 0; transform: rotate(0deg) scale(1); }');
      // The check is the seal's: black on the seal's blue.
      expect(css).toMatch(/\.contact-profile-thanks > svg \{[^}]*background: var\(--color-accent\);/);
      const thanks = css.slice(css.indexOf('.contact-profile-thanks {'), css.indexOf('@keyframes contact-profile-thanks-words'));
      expect(thanks).not.toMatch(/drop-shadow|box-shadow/);
      // The duration comes from ACCOMPANY_THANKS_MS (inline), never from a second number here.
      expect(thanks).toContain('animation-name: contact-profile-thanks;');
      expect(thanks).not.toContain('animation: contact-profile-thanks ');
    });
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
