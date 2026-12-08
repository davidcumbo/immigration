import { Power } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import pt from '../../lib/i18n/locales/pt';
import en from '../../lib/i18n/locales/en';
import es from '../../lib/i18n/locales/es';
import fr from '../../lib/i18n/locales/fr';
import sw from '../../lib/i18n/locales/sw';
import { buildMenuPages, menuRoutes, PAGE_ROWS, type CcTile, type MenuContext } from './menuModel';

const ctx = (over: Partial<MenuContext> = {}): MenuContext => ({
  t: (k) => k,
  language: 'pt',
  signedIn: true,
  datingParticipating: true,
  handle: 'janeth',
  theme: 'dark',
  languageCode: 'PT',
  languages: ['en', 'pt', 'fr', 'es', 'sw'],
  onSupport: vi.fn(),
  onSignOut: vi.fn(),
  onSetTheme: vi.fn(),
  onSetLanguage: vi.fn(),
  ...over,
});

/** Every route the old phone drawer and the desktop "Mais" flyout offered. Losing one is a bug. */
const LEGACY_ROUTES = [
  '/turismo', '/videos', '/my-groups', '/eventos', '/specialists', '/services', '/accommodations',
  '/education', '/jobs', '/market',
  '/relationships',
  // Home, Mensagens, Avisos and Procurar left the menu (owner, 2026-11-15) — they stay on the
  // navbar / Feed chrome, so they are not required here.
  '/community', '/shorts', '/countries', '/blog', '/statistics', '/reservations',
  '/credits', '/settings',
  ...['infantil', 'primaria', 'secundaria', 'tecnico', 'superior', 'linguas', 'especializada', 'especial', 'adultos']
    .map((c) => `/education?category=${c}`),
];

const flat = (tiles: CcTile[]) =>
  tiles.flatMap((t) => (t.kind === 'cluster' ? t.items : [t]));

/** Columns × rows each shape takes (control-center.css). */
const SPAN: Record<CcTile['kind'], [number, number]> = { cluster: [4, 2], square: [2, 2], pill: [4, 1], pill3: [3, 1], pill2: [2, 1], tall: [1, 2], round: [1, 1] };
/** How many rows a page's tiles take, placed the way `grid-auto-flow: row dense` places them on 4 columns. */
function rows(tiles: CcTile[]): number {
  const taken = new Set<string>();
  let last = 0;
  for (const tile of tiles) {
    const [w, h] = SPAN[tile.kind];
    placing: for (let r = 0; ; r++) {
      for (let c = 0; c + w <= 4; c++) {
        const cells = Array.from({ length: w * h }, (_, i) => `${r + Math.floor(i / w)},${c + (i % w)}`);
        if (cells.some((k) => taken.has(k))) continue;
        cells.forEach((k) => taken.add(k));
        last = Math.max(last, r + h);
        break placing;
      }
    }
  }
  return last;
}

describe('the platform menu keeps every destination', () => {
  it('reaches every route the old menus had', () => {
    const routes = menuRoutes(buildMenuPages(ctx()));
    const missing = LEGACY_ROUTES.filter((r) => !routes.has(r));
    expect(missing).toEqual([]);
  });

  it('offers the conditional destinations only when they apply', () => {
    expect(menuRoutes(buildMenuPages(ctx({ datingParticipating: false }))).has('/relationships')).toBe(false);
    // Only a member can be discoverable there.
    expect(menuRoutes(buildMenuPages(ctx({ signedIn: false, datingParticipating: true }))).has('/relationships')).toBe(false);
  });

  // The accordion grew its page past the screen; the categories are a picker now (the owner, 2026-11-07).
  it('offers the nine education categories as the options of Educação — Categorias, each a place, each its own colour', () => {
    const tile = buildMenuPages(ctx())[1].tiles.find((t) => t.id === 'edu-categories');
    if (!tile || tile.kind === 'cluster' || tile.kind === 'tall' || !tile.options) throw new Error('no categories picker');
    expect(tile.options.map((o) => o.to)).toEqual(
      ['infantil', 'primaria', 'secundaria', 'tecnico', 'superior', 'linguas', 'especializada', 'especial', 'adultos'].map((c) => `/education?category=${c}`),
    );
    expect(tile.options.every((o) => o.solid && o.hint === undefined && !o.onSelect && o.tint === o.id)).toBe(true);
  });

  it('never offers a staff panel: those live in the staff console, unnamed here', () => {
    const routes = [...menuRoutes(buildMenuPages(ctx()))];
    expect(routes.filter((route) => /^\/(admin|employee)\b/.test(route))).toEqual([]);
  });

  it('has the actions that are not routes: support, sign out, theme, language, the education accordion', () => {
    const pages = buildMenuPages(ctx());
    const tiles = pages.flatMap((p) => flat(p.tiles));
    const ids = new Set(tiles.map((t) => t.id));
    for (const id of ['support', 'signout', 'theme', 'language', 'edu-categories']) expect(ids.has(id)).toBe(true);
  });

  it('does not offer sign out to a visitor', () => {
    const ids = new Set(buildMenuPages(ctx({ signedIn: false })).flatMap((p) => flat(p.tiles)).map((t) => t.id));
    expect(ids.has('signout')).toBe(false);
  });

  it('does not offer Home, Mensagens, Avisos, Procurar or Perfil — those live outside this menu', () => {
    const ids = new Set(buildMenuPages(ctx()).flatMap((p) => flat(p.tiles)).map((t) => t.id));
    for (const id of ['home', 'messages', 'notifications', 'search', 'profile']) expect(ids.has(id)).toBe(false);
    const routes = menuRoutes(buildMenuPages(ctx()));
    for (const route of ['/', '/messages', '/notifications', '/search', '/profile']) expect(routes.has(route)).toBe(false);
  });
});

describe('the platform menu is well formed', () => {
  it('has two pages and no more, each with tiles', () => {
    const pages = buildMenuPages(ctx());
    expect(pages.map((p) => p.id)).toEqual(['compact', 'more']);
    for (const p of pages) expect(p.tiles.length).toBeGreaterThan(0);
  });

  it('gives a visitor the same destinations plus "Entrar" first, across the first row', () => {
    const visitor = buildMenuPages(ctx({ signedIn: false }));
    const member = menuRoutes(buildMenuPages(ctx()));
    expect([...menuRoutes(visitor)].filter((r) => !member.has(r))).toEqual(['/auth']);
    expect(member.has('/auth')).toBe(false);
    expect(visitor[0].tiles[0]).toMatchObject({ kind: 'pill', id: 'signin', to: '/auth' });
    // Page two for a visitor (owner, 2026-11-15): Reservas/Blog/Créditos, then Ajuda, Ajustes,
    // Guardados as the closing half-pill.
    expect(visitor[1].tiles.slice(-6).map((t) => t.id)).toEqual([
      'reservations', 'blog', 'credits', 'support', 'settings', 'saved',
    ]);
  });

  // The owner, 2026-11-07: "ponha seus nomes abaixo do círculo … apenas 1 nome para cada".
  it('gives every round button one word for under its circle, and nothing else gets one', () => {
    const pages = buildMenuPages(ctx({ signedIn: false }));
    const round = pages.flatMap((p) => p.tiles).flatMap((t) => (t.kind === 'cluster' ? t.items : t.kind === 'round' ? [t] : []));
    // 4 in the services cluster + 8 lone rounds (discover / people / Ajuda+Ajustes on page 2;
    // Guardados is a half-pill now). HIMMIH Pins round removed.
    expect(round.length).toBe(12);
    for (const item of round) expect(item.short, item.id).toMatch(/^menuWord\w+$/i);
    const others = pages.flatMap((p) => p.tiles).filter((t) => t.kind !== 'cluster' && t.kind !== 'round');
    for (const t of others) expect('short' in t && t.short).toBeFalsy();
  });

  // 9 letters of a 600-weight 11px face is ~50px: the most a 51.5px cell (a 320px phone) holds.
  it('keeps every word, in every language, to one token of at most nine letters', () => {
    for (const dict of [pt, en, es, fr, sw]) {
      const words = Object.entries(dict).filter(([k]) => k.startsWith('menuWord'));
      expect(words.length).toBe(18);
      for (const [key, word] of words) {
        expect(word, key).toMatch(/^\S+$/);
        expect(word.length, `${key}=${word}`).toBeLessThanOrEqual(9);
      }
    }
  });

  // The pickers' options carry one word under their circle (74px wide, 12px type: eleven letters fit).
  it('keeps the "+" and category option words to one token of at most eleven letters, in every language', () => {
    for (const dict of [pt, en, es, fr, sw]) {
      const words = Object.entries(dict).filter(([k]) => k.startsWith('menuEdu') || k.startsWith('menuCreate'));
      expect(words.length).toBe(11);
      for (const [key, word] of words) {
        expect(word, key).toMatch(/^\S+$/);
        expect(word.length, `${key}=${word}`).toBeLessThanOrEqual(11);
      }
    }
  });

  // The owner, 2026-11-07: the two sliders open a picker; every language, and every mode, has its own colour.
  // The theme's picker holds the four looks (Escuro, Claro, Pink, Preto e branco).
  it('gives the theme slider the four looks and the language slider one per language, in the platform\'s order', () => {
    const c = ctx({ theme: 'dark', language: 'pt' });
    const talls = buildMenuPages(c)[1].tiles.filter((t) => t.kind === 'tall');
    const theme = talls.find((t) => t.id === 'theme');
    const language = talls.find((t) => t.id === 'language');
    if (theme?.kind !== 'tall' || language?.kind !== 'tall') throw new Error('sliders missing');
    expect(theme.options.map((o) => [o.id, o.tint, o.active, o.hint])).toEqual([
      ['dark', 'dark', true, 'Active'], ['light', 'light', false, 'Inactive'], ['pink', 'pink', false, 'Inactive'], ['mono', 'mono', false, 'Inactive'],
    ]);
    const available = language.options.filter((o) => !o.disabled);
    expect(available.map((o) => [o.id, o.glyph, o.label, o.active])).toEqual([
      ['en', 'EN', 'English', false], ['pt', 'PT', 'Português', true], ['fr', 'FR', 'Français', false], ['es', 'ES', 'Español', false], ['sw', 'SW', 'Kiswahili', false],
    ]);
    // Full registry is visible: African + Arabic stay listed but not choosable until dictionaries ship.
    expect(language.options.length).toBeGreaterThan(5);
    expect(language.options.some((o) => o.id === 'ar' && o.disabled)).toBe(true);
    expect(language.options.some((o) => o.id === 'umb' && o.disabled)).toBe(true);
    expect(language.options.find((o) => o.id === 'ar')?.onSelect).toBeUndefined();
    // The languages' circles are their colour whole (the owner); the theme's are glass until chosen.
    expect(language.options.every((o) => o.solid)).toBe(true);
    expect(theme.options.some((o) => o.solid)).toBe(false);
    theme.options[1].onSelect?.();
    expect(c.onSetTheme).toHaveBeenCalledWith('light');
    theme.options[2].onSelect?.();
    expect(c.onSetTheme).toHaveBeenCalledWith('pink');
    theme.options[3].onSelect?.();
    expect(c.onSetTheme).toHaveBeenCalledWith('mono');
    language.options.find((o) => o.id === 'sw')?.onSelect?.();
    expect(c.onSetLanguage).toHaveBeenCalledWith('sw');
  });

  it('draws Sair with the power symbol, the one the old corner button had', () => {
    const signout = buildMenuPages(ctx())[1].tiles.find((t) => t.id === 'signout');
    expect(signout && 'icon' in signout && signout.icon).toBe(Power);
  });

  it('puts every destination on exactly one page', () => {
    const tiles = buildMenuPages(ctx()).flatMap((p) => flat(p.tiles));
    const routes = tiles.map((t) => ('to' in t ? t.to : undefined)).filter(Boolean) as string[];
    const twice = routes.filter((r, i) => routes.indexOf(r) !== i);
    expect(twice).toEqual([]);
  });

  // The owner could not find Comunidades: it was one of four unlabelled mini icons in a cluster,
  // wearing the same `Users` glyph as Meus Grupos, which does carry a label. A mini slot is not a
  // place to put a destination a reader is expected to go looking for.
  it('gives the destinations a reader hunts for a tile with a label, not a bare icon', () => {
    const pages = buildMenuPages(ctx());
    const labelled = new Set(
      pages.flatMap((p) => p.tiles).filter((t) => t.kind !== 'cluster' && t.kind !== 'round').map((t) => ('to' in t ? t.to : undefined)),
    );
    for (const route of ['/community', '/blog', '/countries']) expect(labelled.has(route)).toBe(true);
  });

  it('never shows an emoji, even if a translation still carries one', () => {
    const pages = buildMenuPages(ctx({ t: () => '📍 Some label' }));
    const labels = pages.flatMap((p) => flat(p.tiles)).map((t) => t.label);
    expect(labels.every((l) => !/^[^\p{L}\p{N}]/u.test(l))).toBe(true);
  });

  it('starts every label with a capital, whatever the translation does', () => {
    const labels = buildMenuPages(ctx({ t: () => 'vídeos' })).flatMap((p) => flat(p.tiles)).map((t) => t.label);
    expect(labels.every((l) => l[0] === l[0].toLocaleUpperCase())).toBe(true);
  });

  it('gives every tile on a page its own id, since the id is the React key', () => {
    for (const page of buildMenuPages(ctx())) {
      const ids = page.tiles.map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('lays the two pages out in their groups', () => {
    const [first, second] = buildMenuPages(ctx()).map((p) => p.tiles.map((t) => `${t.kind}:${t.id}`));
    expect(first).toEqual([
      'cluster:cluster-services',
      'round:shorts', 'round:turismo', 'round:events',
      'round:my-groups', 'pill3:community',
      'round:education', 'round:market', 'pill2:credits',
      'pill2:reservations', 'pill2:blog',
    ]);
    expect(second).toEqual([
      'pill:relationships', 'pill2:destinations', 'pill2:videos', 'pill:edu-categories', 'pill2:scholarships',
      'tall:theme', 'tall:language',
      'round:settings', 'round:support', 'pill2:signout', 'pill2:saved',
    ]);
  });

  it('puts Guardados as a half-pill where Sair was, and Sair where Ajustes was', () => {
    expect(buildMenuPages(ctx())[0].tiles.slice(-2).map((t) => t.id)).toEqual(['reservations', 'blog']);
    expect(buildMenuPages(ctx())[1].tiles.slice(-4).map((t) => `${t.kind}:${t.id}`)).toEqual([
      'round:settings', 'round:support', 'pill2:signout', 'pill2:saved',
    ]);
    expect(buildMenuPages(ctx({ signedIn: false }))[1].tiles.slice(-6).map((t) => t.id)).toEqual([
      'reservations', 'blog', 'credits', 'support', 'settings', 'saved',
    ]);
  });

  it('labels the reservations tile with the short Reservas word, not the long page title', () => {
    const tile = buildMenuPages(ctx({ t: (k) => (k === 'menuReservations' ? 'Reservas' : k) }))[0].tiles.find((t) => t.id === 'reservations');
    expect(tile && 'label' in tile ? tile.label : null).toBe('Reservas');
    expect(tile && 'label' in tile ? tile.label : '').not.toMatch(/minhas/i);
  });

  it('labels the credits tile AI credits, not the long page title', () => {
    const tile = buildMenuPages(ctx({ t: (k) => (k === 'menuAiCredits' ? 'AI credits' : k) }))[0].tiles.find((t) => t.id === 'credits');
    expect(tile && 'label' in tile ? tile.label : null).toBe('AI credits');
  });

  // Owner, 2026-11-15: one shared outline; half-pill faces in a 2×2 alone on top.
  it('opens page one with Peritos / Serviços / Estadia / Empregos in one cluster', () => {
    const lead = buildMenuPages(ctx())[0].tiles[0];
    expect(lead.kind).toBe('cluster');
    if (lead.kind !== 'cluster') throw new Error('expected cluster');
    expect(lead.id).toBe('cluster-services');
    expect(lead.items.map((i) => i.id)).toEqual(['specialists', 'services', 'accommodations', 'jobs']);
    // Alone on the top band: the next tile is discover (Shorts), not another lead service.
    expect(buildMenuPages(ctx())[0].tiles[1]?.id).toBe('shorts');
  });
});

// The owner, 2026-11-06: "Remova os botões pequenos e ponha fora de caixa para serem mais acessíveis."
describe('the platform menu has no small buttons', () => {
  it('gives every destination the small buttons led to a whole tile of its own, on the first page', () => {
    const first = buildMenuPages(ctx())[0].tiles;
    const destinations = new Set(flat(first).map((t) => t.to));
    // Discover / people / account tiles that used to be mini buttons — each a whole cell now.
    // The four lead services share one cluster outline (big discs, not mini icons).
    for (const route of ['/specialists', '/services', '/accommodations', '/jobs', '/my-groups', '/eventos', '/shorts', '/market', '/education', '/turismo']) {
      expect(destinations.has(route)).toBe(true);
    }
  });

  // The owner, 2026-11-07: "O salto do menu seguinte deve acontecer em qualquer lado do menu … nada de
  // rolar". The menu never scrolls, so no page may be taller than one screen: six rows fit down to a
  // 320×640 phone (control-center.css sizes the cell for six rows by height as well as width).
  it('keeps every page, for a member and a visitor, with or without Namoro, to six rows — and two pages', () => {
    for (const signedIn of [true, false]) {
      for (const datingParticipating of [true, false]) {
        const pages = buildMenuPages(ctx({ signedIn, datingParticipating }));
        expect(pages.map((p) => p.id)).toEqual(['compact', 'more']);
        for (const page of pages) expect(rows(page.tiles), `${page.id} signedIn=${signedIn} dating=${datingParticipating}`).toBeLessThanOrEqual(PAGE_ROWS);
      }
    }
    expect(PAGE_ROWS).toBe(6);
  });

  it('ends the menu with Guardados for a member; a visitor has nothing to sign out of', () => {
    const member = buildMenuPages(ctx())[1].tiles;
    expect(member[member.length - 1].id).toBe('saved');
    expect(member[member.length - 2].id).toBe('signout');
    expect(buildMenuPages(ctx({ signedIn: false })).flatMap((p) => p.tiles).map((t) => t.id)).not.toContain('signout');
  });
});
