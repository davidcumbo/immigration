import { describe, expect, it, vi } from 'vitest';
import { buildMenuPages, menuRoutes, type CcTile, type MenuContext } from './menuModel';

const ctx = (over: Partial<MenuContext> = {}): MenuContext => ({
  t: (k) => k,
  language: 'pt',
  signedIn: true,
  isAdmin: true,
  isWorker: true,
  datingParticipating: true,
  hasNewMessages: false,
  hasNewNotifications: false,
  handle: 'janeth',
  theme: 'dark',
  languageCode: 'PT',
  languageIndex: 1,
  languageCount: 4,
  eduExpanded: true,
  onSupport: vi.fn(),
  onSignOut: vi.fn(),
  onToggleTheme: vi.fn(),
  onCycleLanguage: vi.fn(),
  onToggleEducation: vi.fn(),
  ...over,
});

/** Every route the old phone drawer and the desktop "Mais" flyout offered. Losing one is a bug. */
const LEGACY_ROUTES = [
  '/turismo', '/videos', '/my-groups', '/eventos', '/specialists', '/services', '/accommodations',
  '/education', '/jobs', '/market', '/pins',
  '/relationships', '/messages', '/notifications',
  // "Explorar" lives at /search (its Explore grid); the old '/popular' was never a route.
  '/', '/community', '/search', '/shorts', '/countries', '/blog', '/statistics', '/reservations',
  '/profile', '/credits', '/settings', '/admin',
  ...['infantil', 'primaria', 'secundaria', 'tecnico', 'superior', 'linguas', 'especializada', 'especial', 'adultos']
    .map((c) => `/education?category=${c}`),
];

const flat = (tiles: CcTile[]) =>
  tiles.flatMap((t) => (t.kind === 'cluster' ? [...t.big, ...t.mini] : [t]));

describe('the platform menu keeps every destination', () => {
  it('reaches every route the old menus had', () => {
    const routes = menuRoutes(buildMenuPages(ctx()));
    const missing = LEGACY_ROUTES.filter((r) => !routes.has(r));
    expect(missing).toEqual([]);
  });

  it('offers the conditional destinations only when they apply', () => {
    const plain = menuRoutes(buildMenuPages(ctx({ isAdmin: false, isWorker: false, datingParticipating: false, eduExpanded: false })));
    expect(plain.has('/relationships')).toBe(false);
    expect(plain.has('/admin')).toBe(false);
    // The education categories are an accordion: closed, only the page itself is reachable.
    expect(plain.has('/education')).toBe(true);
    expect(plain.has('/education?category=infantil')).toBe(false);
  });

  it('offers each panel to the role that owns it', () => {
    expect(menuRoutes(buildMenuPages(ctx({ isAdmin: true, isWorker: false }))).has('/admin')).toBe(true);
    expect(menuRoutes(buildMenuPages(ctx({ isAdmin: false, isWorker: true }))).has('/admin')).toBe(true);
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

  it('marks unread messages and notifications', () => {
    const tiles = buildMenuPages(ctx({ hasNewMessages: true, hasNewNotifications: false })).flatMap((p) => flat(p.tiles));
    const dots = (id: string) => tiles.filter((t) => t.id === id).every((t) => 'dot' in t && Boolean(t.dot));
    expect(dots('messages')).toBe(true);
    expect(tiles.filter((t) => t.id === 'notifications').every((t) => !('dot' in t && t.dot))).toBe(true);
  });
});

describe('the platform menu is well formed', () => {
  it('has two pages and no more, each with tiles', () => {
    const pages = buildMenuPages(ctx());
    expect(pages.map((p) => p.id)).toEqual(['compact', 'more']);
    for (const p of pages) expect(p.tiles.length).toBeGreaterThan(0);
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

  it('keeps the compact page in the reference\'s slot order', () => {
    const kinds = buildMenuPages(ctx())[0].tiles.map((t) => t.kind);
    expect(kinds).toEqual(['cluster', 'cluster', 'round', 'round', 'tall', 'tall', 'pill2', 'pill', 'round', 'round']);
  });
});
