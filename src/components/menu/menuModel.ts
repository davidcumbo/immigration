import type { LucideIcon } from 'lucide-react';
import {
  Award, Baby, Bell, Book, BookOpen, Briefcase, Building2, Calendar, Clapperboard, Globe, GraduationCap,
  Heart, HelpCircle, Home, Languages, LogOut, MapPin, MessageSquare, Moon, Pin, Search, Settings, Shield,
  ShoppingBag, Sparkles, Star, Sun, User, UserCog, Users, Wrench,
} from 'lucide-react';

/**
 * What the platform menu contains, as data. The menu is drawn like the iOS Control Center
 * (see ControlCenter.tsx), which has a handful of tile shapes and no headings, so this file
 * decides which destination gets which shape — and is the one place a destination can be lost,
 * which is why menuModel.test.ts asserts every route the old drawer and flyout had is still here.
 */

export interface CcItem {
  id: string;
  icon: LucideIcon;
  label: string;
  /** A route. Exactly one of `to` / `onClick` is set. */
  to?: string;
  onClick?: () => void;
  subtitle?: string;
  /** Unread marker on the icon disc. */
  dot?: boolean;
  /** Activating it does not close the menu (a toggle, an accordion). */
  keepOpen?: boolean;
  /** Draws the row muted — a destructive or secondary action, not a place. */
  quiet?: boolean;
}

export type CcTile =
  /** pill = full width, pill2 = half width, square = 2×2 cells, round = 1×1. */
  | (CcItem & { kind: 'pill' | 'pill2' | 'square' | 'round'; chevrons?: boolean })
  /** A 2×2 tile of round buttons: three large, and a 2×2 of small ones in the fourth cell. */
  | { kind: 'cluster'; id: string; label: string; big: CcItem[]; mini: CcItem[]; expandTo?: string }
  /** A 1×2 vertical pill drawn like a slider; here a two-or-more-state control. */
  | { kind: 'tall'; id: string; icon: LucideIcon; label: string; fill: number; badge?: string; onClick: () => void };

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
  isAdmin: boolean;
  isWorker: boolean;
  datingParticipating: boolean;
  hasNewMessages: boolean;
  hasNewNotifications: boolean;
  handle?: string;
  theme: 'dark' | 'light';
  languageCode: string;
  languageIndex: number;
  languageCount: number;
  eduExpanded: boolean;
  onSupport: () => void;
  onSignOut: () => void;
  onToggleTheme: () => void;
  onCycleLanguage: () => void;
  onToggleEducation: () => void;
}

/** The menu never shows an emoji, even if a translation still carries one. */
const clean = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '').trim();
const cap = (s: string) => (s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s);

export function buildMenuPages(ctx: MenuContext): CcPage[] {
  const L = (key: string, fallback: string) => cap(clean(ctx.t(key) || fallback));
  const go = (id: string, icon: LucideIcon, label: string, to: string, extra: Partial<CcItem> = {}): CcItem => ({ id, icon, label, to, ...extra });

  // ── every destination the old drawer and the desktop flyout had ────────────────────────
  const home = go('home', Home, L('inicio', 'Página Inicial'), '/');
  const messages = go('messages', MessageSquare, L('messages', 'Mensagens'), '/messages', { dot: ctx.hasNewMessages });
  const notifications = go('notifications', Bell, L('notifications', 'Notificações'), '/notifications', { dot: ctx.hasNewNotifications });
  const relationships = go('relationships', Heart, L('relationships', 'Namoro & Amizade'), '/relationships', { subtitle: ctx.language === 'pt' ? 'Novo' : 'New' });
  const community = go('community', Users, L('community', 'Comunidades'), '/community');
  const myGroups = go('my-groups', Users, L('myGroups', 'Meus Grupos'), '/my-groups');
  const events = go('events', Calendar, L('events', 'Eventos'), '/eventos');
  const explore = go('popular', Search, L('popular', 'Explorar'), '/popular');
  const shorts = go('shorts', Clapperboard, L('shorts', 'Shorts'), '/shorts');
  const videos = go('videos', Clapperboard, L('videos', 'Vídeos'), '/videos');
  const turismo = go('turismo', MapPin, L('turismo', 'Turismo'), '/turismo');
  const destinations = go('destinations', Globe, L('destinations', 'Destinos'), '/countries');
  const blog = go('blog', BookOpen, L('blog', 'Blog'), '/blog');
  const pins = go('pins', Pin, L('himmihPins', 'HIMMIH Pins'), '/pins');
  const specialists = go('specialists', Wrench, L('specialists', 'Especialistas'), '/specialists');
  const services = go('services', Award, L('services', 'Serviços'), '/services');
  const accommodations = go('accommodations', Building2, L('accommodations', 'Alojamentos'), '/accommodations');
  const education = go('education', GraduationCap, L('education', 'Educação'), '/education');
  const jobs = go('jobs', Briefcase, L('jobs', 'Empregos'), '/jobs');
  const market = go('market', ShoppingBag, L('marketCentral', 'Mercado'), '/market');
  const scholarships = go('scholarships', Star, L('scholarships', 'Bolsas de Estudo'), '/statistics');
  const reservations = go('reservations', Calendar, L('myReservations', 'Minhas Reservas'), '/reservations');
  const profile = go('profile', User, L('profile', 'Perfil'), '/profile', { subtitle: ctx.handle ? `@${ctx.handle}` : undefined });
  const credits = go('credits', Sparkles, L('aiCredits', 'Créditos de IA'), '/credits');
  const settings = go('settings', Settings, L('accountSettings', 'Configurações'), '/settings');
  const support: CcItem = { id: 'support', icon: HelpCircle, label: L('support', 'Suporte'), onClick: ctx.onSupport };

  const eduCategories = [
    { id: 'infantil', label: L('eduInfantil', 'Infantil'), icon: Baby },
    { id: 'primaria', label: L('eduPrimaria', 'Primária'), icon: Book },
    { id: 'secundaria', label: L('eduSecundaria', 'Secundária'), icon: BookOpen },
    { id: 'tecnico', label: L('eduTecnico', 'Técnico'), icon: Wrench },
    { id: 'superior', label: L('eduSuperior', 'Superior'), icon: GraduationCap },
    { id: 'linguas', label: L('eduLinguas', 'Línguas'), icon: Languages },
    { id: 'especializada', label: L('eduEspecializada', 'Especializada'), icon: Award },
    { id: 'especial', label: L('eduEspecial', 'Especial'), icon: Heart },
    { id: 'adultos', label: L('eduAdultos', 'Adultos'), icon: Users },
  ];

  // ── page 1: the compact page, the one that opens ──────────────────────────────────────
  // Two clusters of round buttons, two round buttons, the two tall pills, one half-width
  // pill and two more round buttons: the reference's main page, slot for slot.
  const theme = ctx.theme;
  const compact: CcPage = {
    id: 'compact',
    icon: Home,
    solid: true,
    label: L('inicio', 'Início'),
    tiles: [
      { kind: 'cluster', id: 'cluster-social', label: L('connectionsAndMessages', 'Conexões & Mensagens'), expandTo: 'connect',
        big: [home, messages, notifications], mini: [explore, community, events, shorts] },
      { kind: 'cluster', id: 'cluster-services', label: L('services', 'Serviços'), expandTo: 'services',
        big: [specialists, accommodations, jobs], mini: [services, market, education, turismo] },
      { kind: 'round', ...profile, subtitle: undefined },
      { kind: 'round', ...settings },
      // The reference's brightness and volume sliders. Here they are the two preferences a
      // reader actually changes on this platform: the theme, and the language.
      { kind: 'tall', id: 'theme', icon: theme === 'dark' ? Moon : Sun, label: L('appearance', 'Aparência'), fill: theme === 'dark' ? 0.43 : 1, onClick: ctx.onToggleTheme },
      { kind: 'tall', id: 'language', icon: Languages, label: L('language', 'Idioma'), fill: (ctx.languageIndex + 1) / Math.max(1, ctx.languageCount), badge: ctx.languageCode, onClick: ctx.onCycleLanguage },
      { kind: 'pill2', ...credits },
      { kind: 'round', ...pins },
      { kind: 'round', ...support, keepOpen: false },
    ],
  };

  // ── page 2: connections (the reference's expanded page, full pills and squares) ───────
  const connect: CcPage = {
    id: 'connect',
    icon: Users,
    solid: true,
    label: L('connectionsAndMessages', 'Conexões & Mensagens'),
    tiles: [
      { kind: 'pill', ...messages },
      { kind: 'pill', ...notifications },
      ...(ctx.datingParticipating ? [{ kind: 'pill' as const, ...relationships }] : []),
      { kind: 'square', ...community },
      { kind: 'square', ...myGroups },
      { kind: 'square', ...events },
      { kind: 'pill2', ...home },
    ],
  };

  // ── page 3: explore ───────────────────────────────────────────────────────────────────
  const discover: CcPage = {
    id: 'discover',
    icon: Globe,
    label: L('generalShortcuts', 'Atalhos Gerais'),
    tiles: [
      { kind: 'pill', ...explore },
      { kind: 'square', ...turismo },
      { kind: 'square', ...destinations },
      { kind: 'square', ...pins },
      { kind: 'square', ...videos },
      { kind: 'pill2', ...shorts },
      { kind: 'pill2', ...blog },
    ],
  };

  // ── page 4: services and education ────────────────────────────────────────────────────
  const eduToggle: CcItem = {
    id: 'edu-categories',
    icon: GraduationCap,
    label: `${L('education', 'Educação')} — ${L('categories', 'Categorias')}`,
    onClick: ctx.onToggleEducation,
    keepOpen: true,
  };
  const servicesPage: CcPage = {
    id: 'services',
    icon: Briefcase,
    solid: true,
    label: L('services', 'Serviços'),
    tiles: [
      { kind: 'square', ...specialists },
      { kind: 'square', ...services },
      { kind: 'square', ...accommodations },
      { kind: 'square', ...jobs },
      { kind: 'pill', ...market },
      { kind: 'pill', ...education },
      { kind: 'pill', ...eduToggle, chevrons: true },
      ...(ctx.eduExpanded
        ? [
            ...eduCategories.map((c) => ({ kind: 'pill' as const, id: `edu-${c.id}`, icon: c.icon, label: c.label, to: `/education?category=${c.id}` })),
            { kind: 'pill' as const, id: 'edu-all', icon: BookOpen, label: L('viewAll', 'Ver Tudo'), to: '/education' },
          ]
        : []),
      { kind: 'pill', ...scholarships },
      { kind: 'pill', ...reservations },
    ],
  };

  // ── page 5: the account ───────────────────────────────────────────────────────────────
  const account: CcPage = {
    id: 'account',
    icon: User,
    solid: true,
    label: L('accountSettings', 'Conta'),
    tiles: [
      { kind: 'pill', ...profile },
      { kind: 'pill', ...credits },
      { kind: 'pill', ...settings },
      { kind: 'pill', ...support },
      ...(ctx.isAdmin ? [{ kind: 'pill' as const, ...go('admin', Shield, L('adminPanel', 'Painel de Administração'), '/admin') }] : []),
      ...(ctx.isWorker ? [{ kind: 'pill' as const, ...go('worker', UserCog, L('workerPanelTitle', 'Painel de Funcionário'), '/admin') }] : []),
      ...(ctx.signedIn ? [{ kind: 'pill' as const, id: 'signout', icon: LogOut, label: L('logOut', 'Sair'), onClick: ctx.onSignOut, quiet: true }] : []),
    ],
  };

  return [compact, connect, discover, servicesPage, account];
}

/** Every route reachable from a set of pages — what the "nothing was lost" test compares. */
export function menuRoutes(pages: CcPage[]): Set<string> {
  const out = new Set<string>();
  const add = (i: CcItem) => { if (i.to) out.add(i.to); };
  for (const page of pages) {
    for (const tile of page.tiles) {
      if (tile.kind === 'cluster') [...tile.big, ...tile.mini].forEach(add);
      else if (tile.kind !== 'tall') add(tile);
    }
  }
  return out;
}
