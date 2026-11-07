import type { LucideIcon } from 'lucide-react';
import {
  Award, Baby, Bell, Book, BookOpen, Bookmark, Briefcase, Building2, Calendar, Clapperboard, Globe, GraduationCap,
  Heart, HelpCircle, Home, Languages, LayoutGrid, LogIn, MapPin, MessageSquare, Moon, Pin, Power, Search, Settings,
  ShoppingBag, Sparkles, Star, Sun, User, Users, Wrench, Contrast,
} from 'lucide-react';
import { THEMES, baseTheme, type Theme } from '../../lib/themeModes';

/** The appearance tile's glyph for each look (Settings › Aparência has the full choice). */
const THEME_ICON: Record<Theme, LucideIcon> = { dark: Moon, light: Sun, pink: Heart, mono: Contrast };
/** Each look's name in the menu's picker: its key and the Portuguese the menu falls back to. */
const THEME_MENU_LABEL: Record<Theme, [string, string]> = {
  dark: ['menuDarkMode', 'Modo escuro'], light: ['menuLightMode', 'Modo claro'], pink: ['menuPinkMode', 'Modo Pink'], mono: ['menuMonoMode', 'Preto e branco'],
};

/**
 * What the platform menu contains, as data. The menu is drawn like the iOS Control Center
 * (see ControlCenter.tsx), which has a handful of tile shapes and no headings, so this file
 * decides which destination gets which shape — and is the one place a destination can be lost,
 * which is why menuModel.test.ts asserts every route the old drawer and flyout had is still here.
 *
 * TWO pages, and every destination appears on exactly one of them (the owner's call: "nao quero
 * que tenha varias telas de scroling no menu, apenas 2"). It used to be five, and the extra three
 * were near-duplicates by construction: each cluster on page one had an `expandTo` that scrolled
 * to a page repeating the same destinations as full pills. That is how the reference behaves, but
 * here it meant Mensagens, Notificações, Comunidade, Eventos, Especialistas, Alojamentos, Empregos,
 * Serviços, Mercado, Educação, Perfil, Créditos, Definições and Suporte each existed twice. Page
 * two is exactly the remainder — what page one has no room for — so nothing repeats and nothing
 * was dropped. `menuRoutes` + the test still guard the second half.
 *
 * No small buttons (the owner, 2026-11-06: "Remova os botões pequenos e ponha fora de caixa para
 * serem mais acessíveis"). Each cluster used to end in a 2×2 of mini buttons — eight destinations
 * on targets of ~24px. A cluster is now four big buttons and nothing else, and what the minis led
 * to are round tiles of their own, a whole cell each, with the grid's 16px between them.
 */

export interface CcItem {
  id: string;
  icon: LucideIcon;
  label: string;
  /** A route. Exactly one of `to` / `onClick` is set. */
  to?: string;
  onClick?: () => void;
  subtitle?: string;
  /** The one word under a round button; `label` stays the full, accessible name. */
  short?: string;
  /** Unread marker on the icon disc. */
  dot?: boolean;
  /** Activating it does not close the menu (a toggle, an accordion). */
  keepOpen?: boolean;
  /** Draws the row muted — a destructive or secondary action, not a place. */
  quiet?: boolean;
  /** A tile that opens a picker of these instead of going somewhere (Educação — Categorias). */
  options?: CcPickOption[];
}

export type CcTile =
  /** pill = full width (4 cells), pill3 = 3 cells, pill2 = half width, square = 2×2 cells, round = 1×1. */
  | (CcItem & { kind: 'pill' | 'pill3' | 'pill2' | 'square' | 'round'; chevrons?: boolean })
  /** A 2×2 tile holding four large round buttons, one per quadrant. */
  | { kind: 'cluster'; id: string; label: string; items: [CcItem, CcItem, CcItem, CcItem] }
  /** A 1×2 vertical pill drawn like a slider. Tapping it opens its picker (ControlCenter's <Picker>): the
   *  pill enlarged, and under it one round button per option, the way iOS expands its brightness tile. */
  | { kind: 'tall'; id: string; icon: LucideIcon; label: string; fill: number; badge?: string; options: CcPickOption[] };

/** One choice in a picker: a coloured round button with its name and its state under it. */
export interface CcPickOption {
  id: string;
  /** What is drawn in the circle: a glyph, or a short code ("PT"). */
  glyph: LucideIcon | string;
  /** The name under the circle — one word where the full name would not fit its column. */
  label: string;
  /** The full name, for a screen reader and the tooltip, when `label` is a shortening of it. */
  name?: string;
  /** The state line: "Ativo" / "Desativado". An action (the "+" picker's) has no state, and no line. */
  hint?: string;
  active: boolean;
  /** Its colour, by token: control-center.css `--cc-pick-<tint>` and `--cc-pick-<tint>-ink`. */
  tint: string;
  /** The colour covers the whole circle whether chosen or not (the languages); otherwise an unchosen
   *  option is glass with a ring of its colour (the theme's modes). */
  solid?: boolean;
  /** What choosing does: an action that keeps the picker open (`onSelect`), or a place the menu
   *  closes for and goes to (`to`). Exactly one is set. */
  onSelect?: () => void;
  to?: string;
}

/** Each language named in itself — not translated, by definition. */
export const LANGUAGE_NAMES: Record<string, string> = { en: 'English', pt: 'Português', fr: 'Français', es: 'Español', sw: 'Kiswahili' };

export interface CcPage {
  id: string;
  icon: LucideIcon;
  label: string;
  /** The pager fills this page's icon when it is the current one, like the reference's heart. A glyph that is
   *  itself a circle (the globe) would turn into a solid disc, so it stays an outline. */
  solid?: boolean;
  tiles: CcTile[];
}

export interface MenuContext {
  t: (key: string) => string;
  /** The "NEW" chip on a freshly available section is a word, not a key. */
  language: string;
  signedIn: boolean;
  datingParticipating: boolean;
  hasNewMessages: boolean;
  hasNewNotifications: boolean;
  handle?: string;
  theme: Theme;
  languageCode: string;
  /** The platform's languages, in its order (SUPPORTED_LANGUAGES). */
  languages: readonly string[];
  onSupport: () => void;
  onSignOut: () => void;
  onSetTheme: (theme: Theme) => void;
  onSetLanguage: (code: string) => void;
}

/** How many rows of the grid a page may use: six fit one screen down to a 320×640 phone, words and
 *  all (control-center.css sizes the cell by height too, so they fit any screen). */
export const PAGE_ROWS = 6;

/** The menu never shows an emoji, even if a translation still carries one. */
const clean = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '').trim();
const cap = (s: string) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

export function buildMenuPages(ctx: MenuContext): CcPage[] {
  const L = (key: string, fallback: string) => cap(clean(ctx.t(key) || fallback));
  const go = (id: string, icon: LucideIcon, label: string, to: string, extra: Partial<CcItem> = {}): CcItem => ({ id, icon, label, to, ...extra });

  // ── every destination the old drawer and the desktop flyout had ────────────────────────
  // `short` is the one word drawn under a round button (the owner, 2026-11-07: "ponha seus nomes
  // abaixo do círculo … apenas 1 nome para cada"): the `menuWord*` keys, chosen per language to fit a
  // 51px cell on a 320px phone. The full name stays the accessible label and the tooltip.
  const word = (key: string, fallback: string) => L(key, fallback);
  const home = go('home', Home, L('inicio', 'Página Inicial'), '/', { short: word('menuWordHome', 'Início') });
  const messages = go('messages', MessageSquare, L('messages', 'Mensagens'), '/messages', { dot: ctx.hasNewMessages, short: word('menuWordMessages', 'Mensagens') });
  const notifications = go('notifications', Bell, L('notifications', 'Notificações'), '/notifications', { dot: ctx.hasNewNotifications, short: word('menuWordNotifications', 'Avisos') });
  const relationships = go('relationships', Heart, L('relationships', 'Namoro & Amizade'), '/relationships', { subtitle: ctx.language === 'pt' ? 'Novo' : 'New' });
  const community = go('community', Users, L('community', 'Comunidades'), '/community');
  const myGroups = go('my-groups', Users, L('myGroups', 'Meus Grupos'), '/my-groups', { short: word('menuWordGroups', 'Grupos') });
  const events = go('events', Calendar, L('events', 'Eventos'), '/eventos', { short: word('menuWordEvents', 'Eventos') });
  // Search, whose browse state is the Explore grid. '/popular' was never a route — it fell through
  // to Home. Named "Pesquisar", as its glyph says, now that it is one of the main four buttons.
  const search = go('search', Search, L('search', 'Pesquisar'), '/search', { short: word('menuWordSearch', 'Procurar') });
  const shorts = go('shorts', Clapperboard, L('shorts', 'Shorts'), '/shorts', { short: word('menuWordShorts', 'Shorts') });
  const videos = go('videos', Clapperboard, L('videos', 'Vídeos'), '/videos');
  const turismo = go('turismo', MapPin, L('turismo', 'Turismo'), '/turismo', { short: word('menuWordTourism', 'Turismo') });
  const destinations = go('destinations', Globe, L('destinations', 'Destinos'), '/countries');
  const blog = go('blog', BookOpen, L('blog', 'Blog'), '/blog');
  const pins = go('pins', Pin, L('himmihPins', 'HIMMIH Pins'), '/pins', { short: word('menuWordPins', 'Pins') });
  const specialists = go('specialists', Wrench, L('specialists', 'Especialistas'), '/specialists', { short: word('menuWordSpecialists', 'Peritos') });
  const services = go('services', Award, L('services', 'Serviços'), '/services', { short: word('menuWordServices', 'Serviços') });
  const accommodations = go('accommodations', Building2, L('accommodations', 'Alojamentos'), '/accommodations', { short: word('menuWordAccommodation', 'Estadia') });
  const education = go('education', GraduationCap, L('education', 'Educação'), '/education', { short: word('menuWordEducation', 'Educação') });
  const jobs = go('jobs', Briefcase, L('jobs', 'Empregos'), '/jobs', { short: word('menuWordJobs', 'Empregos') });
  const market = go('market', ShoppingBag, L('marketCentral', 'Mercado'), '/market', { short: word('menuWordShop', 'Loja') });
  const scholarships = go('scholarships', Star, L('scholarships', 'Bolsas de Estudo'), '/statistics');
  const reservations = go('reservations', Calendar, L('myReservations', 'As minhas marcações'), '/reservations');
  const saved = go('saved', Bookmark, L('savedPageTitle', 'Guardados'), '/saved', { short: word('menuWordSaved', 'Guardados') });
  const profile = go('profile', User, L('profile', 'Perfil'), '/profile', { subtitle: ctx.handle ? `@${ctx.handle}` : undefined, short: word('menuWordProfile', 'Perfil') });
  const credits = go('credits', Sparkles, L('aiCredits', 'Créditos de IA'), '/credits');
  const settings = go('settings', Settings, L('accountSettings', 'Configurações'), '/settings', { short: word('menuWordSettings', 'Ajustes') });
  const support: CcItem = { id: 'support', icon: HelpCircle, label: L('support', 'Suporte'), onClick: ctx.onSupport, short: word('menuWordHelp', 'Ajuda') };
  const signIn = go('signin', LogIn, L('signIn', 'Entrar'), '/auth');

  // ── the pages ─────────────────────────────────────────────────────────────────────────
  // The menu never scrolls (the owner, 2026-11-07: "O salto do menu seguinte deve acontecer em
  // qualquer lado do menu … nada de rolar"): a swipe anywhere turns one whole page, so every page
  // must fit one screen — at most PAGE_ROWS rows of the 4-column grid (the test counts each, for a
  // member and for a visitor). Still two pages ("apenas 2", the owner's earlier word), read in groups:
  //
  //   1  Início   [ Início  Mensagens ] [ Especialistas Serviços ]   where members talk, and what
  //               [ Avisos  Procurar  ] [ Estadia       Empregos ]   they come for
  //                 Shorts  Turismo   Eventos  Pins                  discover
  //                 Grupos  [ Comunidade                    ]        the people
  //                 Educação  Loja    Perfil   Ajustes               services, the account
  //                 Guardados Ajuda   [ Créditos de IA      ]        (a visitor: "Entrar" first,
  //                                                                   these three on page 2)
  //   2  Mais     [ Namoro & Amizade                        ]
  //               [ Destinos          ] [ Vídeos            ]
  //               [ Educação — Categorias                   ]        a picker of the nine
  //               [ Blog              ] [ Bolsas de Estudo  ]
  //                 [Tema] [Idioma]     [ Reservas          ]        the preferences and the
  //                 [    ] [      ]     [ Sair              ]        account, Sair last
  const theme = ctx.theme;
  const accountExtras: CcTile[] = [
    { kind: 'round', ...saved },
    { kind: 'round', ...support },
    { kind: 'pill2', ...credits },
  ];
  const compact: CcPage = {
    id: 'compact',
    icon: Home,
    solid: true,
    label: L('inicio', 'Início'),
    tiles: [
      // A visitor's first row: "Entrar", across the width, where it cannot be missed (the corners
      // are Back and "+" only — the owner, 2026-11-07).
      ...(ctx.signedIn ? [] : [{ kind: 'pill' as const, ...signIn }]),
      { kind: 'cluster', id: 'cluster-social', label: L('connectionsAndMessages', 'Conexões & Mensagens'),
        items: [home, messages, notifications, search] },
      { kind: 'cluster', id: 'cluster-services', label: L('services', 'Serviços'),
        items: [specialists, services, accommodations, jobs] },
      { kind: 'round', ...shorts },
      { kind: 'round', ...turismo },
      { kind: 'round', ...events },
      { kind: 'round', ...pins },
      // Meus Grupos and Comunidades share the `Users` glyph, which is why Comunidades must never
      // be a bare icon: unlabelled, it read as "Meus Grupos" and the owner could not find it. It
      // keeps its words, on three cells — "Comunidades" is one long word that broke mid-word in a
      // half pill ("Comunidad/es") — and sits beside the groups, where a reader looks for it.
      { kind: 'round', ...myGroups },
      { kind: 'pill3', ...community },
      { kind: 'round', ...education },
      { kind: 'round', ...market },
      { kind: 'round', ...profile, subtitle: undefined },
      { kind: 'round', ...settings },
      ...(ctx.signedIn ? accountExtras : []),
    ],
  };

  // ── page 2: what else there is ──────────────────────────────────────────────────────
  // Educação — Categorias opens a picker of the nine categories (the owner, 2026-11-07: no page may
  // grow past the screen, which the old accordion did): a full-colour circle each, one word under
  // it; choosing one closes the menu and opens the category. The old list's "Ver Tudo" row pointed
  // at `/education`, which page one's own Educação button already is, so it is not repeated.
  const eduCategories = [
    { id: 'infantil', label: L('eduInfantil', 'Infantil'), word: L('menuEduInfantil', 'Infantil'), icon: Baby },
    { id: 'primaria', label: L('eduPrimaria', 'Primária'), word: L('menuEduPrimaria', 'Primária'), icon: Book },
    { id: 'secundaria', label: L('eduSecundaria', 'Secundária'), word: L('menuEduSecundaria', 'Secundária'), icon: BookOpen },
    { id: 'tecnico', label: L('eduTecnico', 'Técnico'), word: L('menuEduTecnico', 'Técnico'), icon: Wrench },
    { id: 'superior', label: L('eduSuperior', 'Superior'), word: L('menuEduSuperior', 'Superior'), icon: GraduationCap },
    { id: 'linguas', label: L('eduLinguas', 'Línguas'), word: L('menuEduLinguas', 'Línguas'), icon: Languages },
    { id: 'especializada', label: L('eduEspecializada', 'Especializada'), word: L('menuEduEspecializada', 'Formação'), icon: Award },
    { id: 'especial', label: L('eduEspecial', 'Especial'), word: L('menuEduEspecial', 'Especial'), icon: Heart },
    { id: 'adultos', label: L('eduAdultos', 'Adultos'), word: L('menuEduAdultos', 'Adultos'), icon: Users },
  ];
  const eduCategoriesTile: CcItem = {
    id: 'edu-categories',
    icon: GraduationCap,
    label: `${L('education', 'Educação')} — ${L('categories', 'Categorias')}`,
    options: eduCategories.map((c) => ({
      id: `edu-${c.id}`,
      glyph: c.icon,
      label: c.word,
      name: c.label,
      active: false,
      tint: `edu-${c.id}`,
      solid: true,
      to: `/education?category=${c.id}`,
    })),
  };
  const more: CcPage = {
    id: 'more',
    icon: LayoutGrid,
    solid: true,
    label: L('more', 'Mais'),
    tiles: [
      // Only a member can be discoverable there, so a visitor's page never carries the extra row.
      ...(ctx.signedIn && ctx.datingParticipating ? [{ kind: 'pill' as const, ...relationships }] : []),
      // Half pills, not the 2×2 squares they were: a page holds six rows now, and the squares took four.
      { kind: 'pill2', ...destinations },
      { kind: 'pill2', ...videos },
      { kind: 'pill', ...eduCategoriesTile, chevrons: true },
      { kind: 'pill2', ...blog },
      { kind: 'pill2', ...scholarships },
      // The reference's brightness and volume sliders. Here they are the two preferences a
      // reader actually changes on this platform: the theme, and the language. Each opens its
      // picker (the owner, 2026-11-07: "devem abrir assim quando clicamos … cada língua deve ser
      // a sua própria cor"); every option carries its own colour token. The theme's picker holds the
      // four looks (src/lib/themeModes.ts: Escuro, Claro, Pink, Preto e branco); the pill is fuller on
      // the light ones, as it was for Claro.
      { kind: 'tall', id: 'theme', icon: THEME_ICON[theme], label: L('appearance', 'Aparência'), fill: baseTheme(theme) === 'dark' ? 0.43 : 1,
        options: THEMES.map((mode) => ({
          id: mode,
          glyph: THEME_ICON[mode],
          label: L(THEME_MENU_LABEL[mode][0], THEME_MENU_LABEL[mode][1]),
          hint: theme === mode ? L('active', 'Ativo') : L('inactive', 'Desativado'),
          active: theme === mode,
          tint: mode,
          onSelect: () => ctx.onSetTheme(mode),
        })) },
      { kind: 'tall', id: 'language', icon: Languages, label: L('language', 'Idioma'), fill: (Math.max(0, ctx.languages.indexOf(ctx.language)) + 1) / Math.max(1, ctx.languages.length), badge: ctx.languageCode,
        options: ctx.languages.map((code) => ({
          id: code,
          glyph: code.toUpperCase(),
          label: LANGUAGE_NAMES[code] ?? code.toUpperCase(),
          hint: ctx.language === code ? L('active', 'Ativo') : L('inactive', 'Desativado'),
          active: ctx.language === code,
          tint: code,
          solid: true,
          onSelect: () => ctx.onSetLanguage(code),
        })) },
      { kind: 'pill2', ...reservations },
      // Sign out is a named tile, here and only here, with the power symbol the old corner button
      // had (the owner, 2026-11-07: "o símbolo do botão de sair deve ser aquele de desligar"), and
      // the last thing in the menu. A visitor has nothing to sign out of, and finds here instead
      // what a member has on page one.
      ...(ctx.signedIn
        ? [{ kind: 'pill2' as const, id: 'signout', icon: Power, label: L('logOut', 'Sair'), onClick: ctx.onSignOut, quiet: true }]
        : accountExtras),
      // No admin or employee row: those panels live in the staff console, whose address the
      // public app never names (src/console).
    ],
  };

  return [compact, more];
}

/** Every route reachable from a set of pages — what the "nothing was lost" test compares. */
export function menuRoutes(pages: CcPage[]): Set<string> {
  const out = new Set<string>();
  const add = (i: { to?: string }) => { if (i.to) out.add(i.to); };
  for (const page of pages) {
    for (const tile of page.tiles) {
      if (tile.kind === 'cluster') tile.items.forEach(add);
      else if (tile.kind !== 'tall') { add(tile); tile.options?.forEach(add); }
    }
  }
  return out;
}
