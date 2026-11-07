import React, { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { ArrowLeft, ChevronsUpDown, Languages, Plus } from 'lucide-react';
import { CREATE_ACTIONS, type CreateAction } from '../createActions';
import { Avatar } from '../Avatar';
import { usePlatformReducedMotion } from '../ui/PlatformMotion';
import { motionSprings } from '../../lib/motion';
import { useBackDismiss, type BackDismiss } from '../../hooks/useGoBack';
import { cn } from '../../lib/utils';
import type { CcItem, CcPage, CcPickOption, CcTile } from './menuModel';
import './control-center.css';

/**
 * The platform menu, drawn like the iOS Control Center the owner supplied: a top bar with the
 * "+" (or a visitor's "Entrar") and the close button, a status line, then pages of glass tiles
 * on a four-column grid (round buttons, clusters of four round buttons, pills, squares, tall
 * pills) with the page pager on the right edge. `phone` is a full-screen overlay over a blurred
 * page; `panel`, the desktop rail's "Mais", is a floating glass card holding the same menu as a list
 * of rows drawn like the rail's own (MenuList), with the same corners, status line and pickers.
 *
 * It renders what it is given (menuModel.ts decides the content) and owns only presentation:
 * the portal, the pager, and the open/close behaviour — its motion, and the history step that
 * makes Back close it (useBackDismiss).
 */

export interface ControlCenterProps {
  open: boolean;
  variant: 'phone' | 'panel';
  pages: CcPage[];
  onClose: () => void;
  user?: { name: string; avatarUrl?: string } | null;
  /** The top-right "+": performs one of the Feed bar's own create actions (createActions.ts). A
   *  visitor has none, and the corner stays empty. */
  onCreate?: (action: CreateAction) => void;
  /** The dictionary, for the create options' names (the menu's own tiles are already named in `pages`). */
  t: (key: string) => string;
  languageCode: string;
  labels: { menu: string; back: string; create: string; brand: string; pages: string };
  onPrefetch?: (to: string) => void;
  /** The desktop list only: places the rail beside it already shows, left out so nothing is listed twice
   *  (the owner, 2026-11-07: "só deve aparecer secções que não estão no sidebar"). The phone has no rail. */
  hideRoutes?: readonly string[];
}

interface Ctx extends BackDismiss {
  isActive: (to?: string) => boolean;
  close: () => void;
  prefetch?: (to: string) => void;
  /** Opens a slider's picker (a `tall` tile's id). */
  openPicker: (id: string) => void;
}
const CcContext = createContext<Ctx | null>(null);
/** The "+"'s picker, among the sliders' (whose ids are their tiles'), and Panfilo's input, one step into it. */
const CREATE_PICKER = 'create';
const PANFILO_PICKER = 'create-journey';
/** The Feed's own Panfilo input (PanfiloStartBox.tsx). Loaded when the member asks for it: the chat's
 *  composer is not the menu's to carry on every page. */
const PanfiloStartInput = lazy(() => import('../PanfiloStartBox').then((m) => ({ default: m.PanfiloStartInput })));
/** A flick on the pager strip turns the page; shorter moves are taps. */
export const PAGER_FLICK_PX = 24;
/** A wheel turns one page, then rests this long. */
export const PAGER_WHEEL_MS = 450;
const useCc = () => {
  const ctx = useContext(CcContext);
  if (!ctx) throw new Error('Control Center tile rendered outside <ControlCenter>');
  return ctx;
};

/** A click the browser should handle itself: a new tab or window, or not the main button. */
const opensElsewhere = (e: React.MouseEvent) => e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/**
 * One tap target: a route or an action. A route closes the menu as it opens the page; an action
 * closes it first and runs once the menu's history step is gone, unless it is a toggle.
 */
function Target({ item, className, children, iconOnly, style }: { item: CcItem; className: string; children: React.ReactNode; iconOnly?: boolean; style?: React.CSSProperties }) {
  const cc = useCc();
  const navigate = useNavigate();
  const active = cc.isActive(item.to);
  // A control with no visible words is named and given a tooltip; one with words is named by them.
  const naming = iconOnly ? { 'aria-label': item.label, title: item.label } : {};
  if (item.to) {
    const to = item.to;
    const go = (e: React.MouseEvent) => {
      if (opensElsewhere(e)) return;
      if (active) {
        // The page already open: step out of the menu, then reopen the page in its own place (a
        // list goes back to its top, as it always did) — never a second copy of it in history.
        e.preventDefault();
        cc.closeThen(() => navigate(to, { replace: true }));
        return;
      }
      // The page takes the menu's history step, so Back from it returns to the page under the menu.
      if (cc.holdsStep()) {
        e.preventDefault();
        navigate(to, { replace: true });
      }
      cc.close();
    };
    return (
      <Link
        to={to}
        className={className}
        style={style}
        aria-current={active ? 'page' : undefined}
        onClick={go}
        onMouseEnter={() => cc.prefetch?.(to)}
        onFocus={() => cc.prefetch?.(to)}
        onTouchStart={() => cc.prefetch?.(to)}
        {...naming}
      >
        {children}
      </Link>
    );
  }
  const run = () => item.onClick?.();
  return (
    <button type="button" className={className} style={style} onClick={() => (item.keepOpen ? run() : cc.closeThen(run))} {...naming}>
      {children}
    </button>
  );
}

function Disc({ item }: { item: CcItem }) {
  const Icon = item.icon;
  return (
    <span className="cc-disc">
      <Icon aria-hidden="true" />
      {item.dot && <span className="cc-dot" aria-hidden="true" />}
    </span>
  );
}

function Words({ item, chevrons }: { item: CcItem; chevrons?: boolean }) {
  return (
    <span className="cc-text">
      <span className="cc-title">{item.label}</span>
      {item.subtitle && (
        <span className="cc-sub">
          {item.subtitle}
          {chevrons && <ChevronsUpDown className="cc-chev" aria-hidden="true" />}
        </span>
      )}
    </span>
  );
}

function ItemTile({ tile, style }: { tile: Extract<CcTile, { kind: 'pill' | 'pill3' | 'pill2' | 'square' | 'round' }>; style?: React.CSSProperties }) {
  const cc = useCc();
  const active = cc.isActive(tile.to);
  const shape =
    tile.kind === 'square' ? 'cc-square'
      : tile.kind === 'round' ? 'cc-round'
        : cn('cc-pill', tile.kind === 'pill2' && 'cc-pill--half', tile.kind === 'pill3' && 'cc-pill--wide');
  // `ui-liquid` is the glass itself (surface.css); `cc-glass` is the menu's cut of it.
  const className = cn('cc-glass ui-liquid', shape, active && 'cc-on', tile.quiet && 'cc-quiet');

  // A round tile is the glass disc with its one word under it; the whole column is the target.
  if (tile.kind === 'round') {
    return (
      <Target item={tile} className={cn('cc-round', active && 'cc-on')} style={style} iconOnly>
        <RoundDisc item={tile} className={cn('cc-glass ui-liquid cc-round-disc', active && 'cc-on')} />
        <Word item={tile} />
      </Target>
    );
  }
  const face = (
    <>
      <Disc item={tile} />
      <Words item={tile} chevrons={tile.kind === 'square' ? Boolean(tile.chevrons) : false} />
      {tile.chevrons && tile.kind !== 'square' && <ChevronsUpDown className="cc-chev" aria-hidden="true" />}
    </>
  );
  // A tile with options opens them as a picker over the page, which therefore never grows.
  if (tile.options) {
    return (
      <button type="button" className={className} style={style} aria-haspopup="dialog" onClick={() => cc.openPicker(tile.id)}>
        {face}
      </button>
    );
  }
  return <Target item={tile} className={className} style={style}>{face}</Target>;
}

/** The circle of a round button: the glyph and the unread marker. */
function RoundDisc({ item, className }: { item: CcItem; className: string }) {
  const Icon = item.icon;
  return (
    <span className={className}>
      <Icon aria-hidden="true" />
      {item.dot && <span className="cc-dot" aria-hidden="true" />}
    </span>
  );
}

/** The one word under a round button (the owner, 2026-11-07). Decorative: the target is named by `label`. */
function Word({ item }: { item: CcItem }) {
  return <span className="cc-word" aria-hidden="true">{item.short ?? item.label}</span>;
}

function ClusterTile({ tile, style }: { tile: Extract<CcTile, { kind: 'cluster' }>; style?: React.CSSProperties }) {
  const cc = useCc();
  return (
    <div className="cc-glass ui-liquid cc-cluster" role="group" aria-label={tile.label} style={style}>
      {tile.items.map((item) => (
        <Target key={item.id} item={item} iconOnly className={cn('cc-big', cc.isActive(item.to) && 'cc-on')}>
          <RoundDisc item={item} className="cc-big-disc" />
          <Word item={item} />
        </Target>
      ))}
    </div>
  );
}

/** The slider's drawing: track, level, badge, glyph — the tile on the grid, and enlarged in its picker. */
function TallFace({ tile }: { tile: Extract<CcTile, { kind: 'tall' }> }) {
  const Icon = tile.icon;
  return (
    <>
      <span className="cc-tall-fill" aria-hidden="true" />
      {tile.badge && <span className="cc-tall-badge" aria-hidden="true">{tile.badge}</span>}
      <span className="cc-tall-icon"><Icon aria-hidden="true" /></span>
    </>
  );
}

function TallTile({ tile, style }: { tile: Extract<CcTile, { kind: 'tall' }>; style?: React.CSSProperties }) {
  const cc = useCc();
  return (
    <button
      type="button"
      className={cn('cc-glass ui-liquid cc-tall', tile.fill > 0.33 && 'cc-filled', tile.fill >= 0.95 && 'cc-full')}
      style={{ ...style, ['--cc-level' as string]: tile.fill }}
      aria-label={tile.label}
      title={tile.label}
      aria-haspopup="dialog"
      onClick={() => cc.openPicker(tile.id)}
    >
      <TallFace tile={tile} />
    </button>
  );
}

/**
 * A picker, the way iOS expands its brightness tile (the owner, 2026-11-07): the pill, large and
 * centred, over the page blurred behind it, and under it one round button per option. A slider's
 * options carry their state ("Ativo"/"Desativado"), apply at once and keep the picker open; the "+"'s
 * are actions with no state, which close the menu. Back, Escape or a tap beside it return to the
 * grid. Every option is drawn in its own colour (`--cc-pick-<tint>`, control-center.css).
 */
function Picker({ tile, onBack }: { tile: Extract<CcTile, { kind: 'tall' }>; onBack: () => void }) {
  const cc = useCc();
  const navigate = useNavigate();
  const current = tile.options.find((o) => o.active);
  // The "+" and the categories have no level to show: their pill is the glyph alone, large, in plain glass.
  const glyphOnly = tile.options.every((o) => o.hint === undefined);
  // An option that is a place closes the menu and goes there once the menu's history step is gone.
  const choose = (o: CcPickOption) => (o.to ? cc.closeThen(() => navigate(o.to!)) : o.onSelect?.());
  return (
    <div className={cn('cc-picker', tile.options.length > 5 && 'cc-picker--many')} role="dialog" aria-label={tile.label} onClick={(e) => { if (e.target === e.currentTarget) onBack(); }}>
      <div
        className={cn('cc-glass ui-liquid cc-tall cc-picker-pill', glyphOnly ? 'cc-picker-pill--glyph' : [tile.fill > 0.33 && 'cc-filled', tile.fill >= 0.95 && 'cc-full'])}
        style={{ ['--cc-level' as string]: tile.fill } as React.CSSProperties}
        role="img"
        aria-label={current ? `${tile.label}: ${current.label}` : tile.label}
      >
        <TallFace tile={tile} />
      </div>
      <div className="cc-picker-options" role="group" aria-label={tile.label}>
        {tile.options.map((o, i) => {
          const glyph = typeof o.glyph === 'string' ? o.glyph : <o.glyph aria-hidden="true" />;
          return (
            <button
              key={o.id}
              type="button"
              className={cn('cc-pick', o.active && 'cc-pick--on', o.solid && 'cc-pick--solid', o.hint === undefined && 'cc-pick--action')}
              style={{ ['--cc-i' as string]: i + 1, ['--cc-pick' as string]: `var(--cc-pick-${o.tint})`, ['--cc-pick-ink' as string]: `var(--cc-pick-${o.tint}-ink)` } as React.CSSProperties}
              aria-pressed={o.hint === undefined ? undefined : o.active}
              aria-label={o.name}
              title={o.name}
              onClick={() => choose(o)}
            >
              <span className="cc-glass ui-liquid cc-pick-disc">{glyph}</span>
              <span className="cc-pick-name">{o.label}</span>
              {o.hint !== undefined && <span className="cc-pick-hint">{o.hint}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The picker a tile opens: a slider's own, or a tile's list of options (Educação — Categorias) drawn
 *  the same way, with the tile's glyph in the pill. */
function pickerOf(pages: CcPage[], id: string): Extract<CcTile, { kind: 'tall' }> | undefined {
  for (const tile of pages.flatMap((p) => p.tiles)) {
    if (tile.id !== id) continue;
    if (tile.kind === 'tall') return tile;
    if (tile.kind !== 'cluster' && tile.options) return { kind: 'tall', id: tile.id, icon: tile.icon, label: tile.label, fill: 0, options: tile.options };
  }
  return undefined;
}

/**
 * The desktop "Mais" as a list (the owner, 2026-11-07: "aqui no computador, os botões do MENU (mais) devem
 * estar em forma de lista exactamente como no sidebar esquerdo, mas sempre glass"). The same pages, in the
 * same order, one row per destination — a cluster gives its four, a slider or Educação — Categorias a row
 * that opens its picker, with the current choice beside it — drawn like the rail's rows (Navigation.tsx:
 * 24px glyph, the large medium-weight word, the open page bold in the accent) on the panel's glass. The
 * two pages are two groups with a hairline between them. Nothing is lost: the rows are the tiles.
 */
type ListRow =
  | { kind: 'item'; item: CcItem; quiet?: boolean; opens?: boolean }
  | { kind: 'picker'; tile: Extract<CcTile, { kind: 'tall' }> };

export function listRowsOf(page: CcPage): ListRow[] {
  return page.tiles.flatMap((tile): ListRow[] => {
    if (tile.kind === 'cluster') return tile.items.map((item) => ({ kind: 'item', item }));
    if (tile.kind === 'tall') return [{ kind: 'picker', tile }];
    return [{ kind: 'item', item: tile, quiet: tile.quiet, opens: Boolean(tile.options) }];
  });
}

function RowIcon({ icon: Icon, dot }: { icon: CcItem['icon']; dot?: boolean }) {
  return (
    <span className="cc-row-icon">
      <Icon aria-hidden="true" />
      {dot && <span className="cc-dot" aria-hidden="true" />}
    </span>
  );
}

function ListRowView({ row, index }: { row: ListRow; index: number }) {
  const cc = useCc();
  const style = { ['--cc-i' as string]: index } as React.CSSProperties;
  if (row.kind === 'picker') {
    // Its name only, as every rail row: in the slim card the current choice beside it cut the name
    // ("Aparên…"). The glyph already tells it (the moon or the sun; the status line's "PT"), and the
    // picker it opens names it.
    return (
      <button type="button" className="cc-row" style={style} aria-haspopup="dialog" onClick={() => cc.openPicker(row.tile.id)}>
        <RowIcon icon={row.tile.icon} />
        <span className="cc-row-label">{row.tile.label}</span>
        <ChevronsUpDown className="cc-row-chev" aria-hidden="true" />
      </button>
    );
  }
  const { item } = row;
  const className = cn('cc-row', cc.isActive(item.to) && 'cc-on', row.quiet && 'cc-quiet');
  const face = (
    <>
      <RowIcon icon={item.icon} dot={item.dot} />
      <span className="cc-row-label">{item.label}</span>
      {row.opens && <ChevronsUpDown className="cc-row-chev" aria-hidden="true" />}
    </>
  );
  if (row.opens) {
    return <button type="button" className={className} style={style} aria-haspopup="dialog" onClick={() => cc.openPicker(item.id)}>{face}</button>;
  }
  return <Target item={item} className={className} style={style}>{face}</Target>;
}

function MenuList({ pages, hideRoutes = [] }: { pages: CcPage[]; hideRoutes?: readonly string[] }) {
  let index = 0;
  const groups = pages
    .map((page) => ({ page, rows: listRowsOf(page).filter((row) => row.kind !== 'item' || !row.item.to || !hideRoutes.includes(row.item.to)) }))
    .filter((group) => group.rows.length > 0);
  return (
    <div className="cc-list">
      {groups.map(({ page, rows }) => (
        <nav key={page.id} className="cc-list-group" aria-label={page.label}>
          {rows.map((row) => {
            const i = index++;
            return <ListRowView key={row.kind === 'picker' ? row.tile.id : row.item.id} row={row} index={i} />;
          })}
        </nav>
      ))}
    </div>
  );
}

/**
 * `--cc-i` is the tile's place in its page, which control-center.css turns into an animation
 * delay: the tiles settle in a short cascade rather than all at once, the way the reference's do.
 * It is a CSS animation on each tile, not a motion wrapper around it, for two reasons — a wrapper
 * would become the grid item and break every `grid-column: span` the shapes rely on, and an
 * ancestor that animates opacity would become the glass tiles' backdrop root and kill the blur
 * they exist for (see this file's and the stylesheet's header).
 */
function renderTile(tile: CcTile, index: number) {
  const style = { ['--cc-i' as string]: index } as React.CSSProperties;
  switch (tile.kind) {
    case 'cluster': return <ClusterTile key={tile.id} tile={tile} style={style} />;
    case 'tall': return <TallTile key={tile.id} tile={tile} style={style} />;
    default: return <ItemTile key={tile.id} tile={tile} style={style} />;
  }
}

function Content(props: ControlCenterProps & { back: BackDismiss; reduced: boolean }) {
  const { pages, onClose, user, onCreate, languageCode, labels, variant, back } = props;
  // The "+"'s picker (the owner, 2026-11-07: "deve abrir como abre o botão de línguas"): the Feed
  // bar's own create actions (createActions.ts), one full-colour circle each; choosing one closes the
  // menu and the Feed performs it, once the menu's history step is gone.
  const createTile: Extract<CcTile, { kind: 'tall' }> | undefined = onCreate && {
    kind: 'tall',
    id: CREATE_PICKER,
    icon: Plus,
    label: labels.create,
    fill: 0,
    options: CREATE_ACTIONS.map((action) => ({
      id: action.id,
      glyph: action.icon,
      // One word under the circle; the Feed bar's own words stay its accessible name.
      label: action.id === 'journey' ? 'Panfilo.ai' : props.t(action.id === 'story' ? 'menuCreateStory' : 'menuCreatePost') || action.fallback,
      name: props.t(action.key) || action.fallback,
      active: false,
      tint: `create-${action.id}`,
      solid: true,
      // Panfilo's box opens right here, one step into the picker (the owner, 2026-11-07: "o Panfilo
      // do feed deve abrir aí mesmo no menu … digitar no menu"); the other two hand over to the Feed.
      onSelect: action.id === 'journey'
        ? () => setPickerId(PANFILO_PICKER)
        : () => back.closeThen(() => onCreate(action.id)),
    })),
  };
  // A picker open over the blurred grid — a slider's, or the "+"'s; Back (the corner) and Escape close it first.
  const [pickerId, setPickerId] = useState<string | null>(null);
  const pickerTile = pickerId === CREATE_PICKER ? createTile : pickerId ? pickerOf(pages, pickerId) : undefined;
  const panfiloOpen = pickerId === PANFILO_PICKER && Boolean(onCreate);
  const pickerOpen = Boolean(pickerTile) || panfiloOpen;
  // One step back: from Panfilo's input to the "+"'s options, from a picker to the grid.
  const pickerBack = useCallback(() => setPickerId((id) => (id === PANFILO_PICKER ? CREATE_PICKER : null)), []);
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      pickerBack();
    };
    // Capture, ahead of the menu's own Escape listener on the same document.
    document.addEventListener('keydown', onKey, { capture: true });
    return () => document.removeEventListener('keydown', onKey, { capture: true });
  }, [pickerOpen, pickerBack]);
  const { pathname, search } = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activePage, setActivePage] = useState(pages[0]?.id);

  const isActive = useCallback((to?: string) => {
    if (!to) return false;
    const [path, query] = to.split('?');
    return query ? path === pathname && `?${query}` === search : path === pathname;
  }, [pathname, search]);

  const scrollToPage = useCallback((id: string) => {
    scrollRef.current?.querySelector(`[data-page="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // The pager strip down the right edge is also a swipe surface (the owner, 2026-11-07: "o scrolling deve
  // acontecer nas duas abas … saltando para o menu seguinte"): a flick up on it opens the next page, a flick
  // down the previous one, the mouse wheel the same — always a whole page, never a free scroll.
  const ids = pages.map((p) => p.id).join(',');
  const activeRef = useRef(activePage);
  activeRef.current = activePage;
  const stepPage = useCallback((direction: 1 | -1) => {
    const at = Math.max(0, pages.findIndex((p) => p.id === activeRef.current));
    const next = pages[Math.min(pages.length - 1, Math.max(0, at + direction))];
    if (next && next.id !== activeRef.current) scrollToPage(next.id);
  }, [pages, scrollToPage]);
  const swipeStartY = useRef<number | null>(null);
  const wheelBusyUntil = useRef(0);
  const onFlickStart = (e: React.TouchEvent) => { swipeStartY.current = e.touches[0]?.clientY ?? null; };
  const onFlickEnd = (e: React.TouchEvent) => {
    const from = swipeStartY.current;
    swipeStartY.current = null;
    const to = e.changedTouches[0]?.clientY;
    if (from == null || to == null) return;
    const dy = to - from;
    // Under 24px is a tap (the tile's own click handles it), not a flick.
    if (Math.abs(dy) >= PAGER_FLICK_PX) stepPage(dy < 0 ? 1 : -1);
  };
  const onWheelPage = (e: React.WheelEvent) => {
    const now = performance.now();
    if (Math.abs(e.deltaY) < 10 || now < wheelBusyUntil.current) return;
    // One page per notch: a wheel reports many events per gesture, and the glide takes ~400ms.
    wheelBusyUntil.current = now + PAGER_WHEEL_MS;
    stepPage(e.deltaY > 0 ? 1 : -1);
  };

  // Which page is in the middle of the screen: the pager lights its icon.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => { for (const e of entries) if (e.isIntersecting) setActivePage((e.target as HTMLElement).dataset.page); },
      { root, rootMargin: '-50% 0px -49.5% 0px', threshold: 0 },
    );
    root.querySelectorAll('[data-page]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids]);

  const ctx: Ctx = { isActive, close: onClose, prefetch: props.onPrefetch, openPicker: setPickerId, ...back };

  // On the phone the empty space around the tiles dismisses the menu, as in the reference.
  const dismissOnEmpty = (e: React.MouseEvent) => {
    if (variant !== 'phone') return;
    if (!(e.target as HTMLElement).closest('.cc-glass, .cc-round, .cc-pager, .cc-status')) onClose();
  };

  return (
    <CcContext.Provider value={ctx}>
      {/* The two corners (the owner, 2026-11-07). Left: Back, the very step the phone's own Back key
          takes (useBackDismiss) — the way out, with the scrim, Escape and that key; with a picker open
          it returns to the grid. Right: the Feed bar's "+", which opens its create options in a
          picker, as the sliders do; it turns into an X while that picker is open, as the Feed's does.
          Sign out is the Sair tile on the second page. */}
      <div className="cc-top">
        <button type="button" className="cc-glass ui-liquid cc-corner" aria-label={labels.back} title={labels.back} onClick={() => (pickerOpen ? pickerBack() : back.back())}>
          <ArrowLeft aria-hidden="true" />
        </button>
        {onCreate ? (
          <button
            type="button"
            className={cn('cc-glass ui-liquid cc-corner', (pickerId === CREATE_PICKER || panfiloOpen) && 'cc-corner--open')}
            data-guide="menu-create"
            aria-label={labels.create}
            title={labels.create}
            aria-haspopup="dialog"
            aria-expanded={pickerId === CREATE_PICKER || panfiloOpen}
            onClick={() => setPickerId((id) => (id === CREATE_PICKER || id === PANFILO_PICKER ? null : CREATE_PICKER))}
          >
            <Plus aria-hidden="true" />
          </button>
        ) : <span className="cc-corner" aria-hidden="true" />}
      </div>

      <div className="cc-status">
        <span>
          {user ? (
            <>
              <span className="cc-status-avatar"><Avatar src={user.avatarUrl} className="w-full h-full" /></span>
              <span className="cc-status-name">{user.name}</span>
            </>
          ) : (
            <span className="cc-status-name">{labels.brand}</span>
          )}
        </span>
        <span aria-hidden="true"><Languages />{languageCode}</span>
      </div>

      {/* The pages, the tab strip and — over both, when open — a slider's picker. `data-picker` blurs
          and dims the pages and the strip under it, the way iOS does under an expanded tile; the
          picker's own glass is a sibling of theirs, so it still sees the page behind the menu. */}
      <div className="cc-body" data-picker={pickerOpen ? 'true' : undefined}>
      {variant === 'panel' ? <MenuList pages={pages} hideRoutes={props.hideRoutes} /> : (<>
      {/* The whole menu pages like iOS's Control Center (the owner, 2026-11-07: "O salto do menu
          seguinte deve acontecer em qualquer lado do menu … nada de rolar"): the scroller never
          scrolls on its own — a flick anywhere, or a wheel notch, turns one whole page, so it never
          rests between two. Every page fits one screen by construction (menuModel's PAGE_ROWS, and a
          cell control-center.css sizes by height too); what used to grow a page — the education
          accordion, the "+" options — opens as a picker over it instead. */}
      <div
        ref={scrollRef}
        className="cc-scroll"
        onClick={dismissOnEmpty}
        onTouchStart={onFlickStart}
        onTouchEnd={onFlickEnd}
        onWheel={onWheelPage}
      >
        {pages.map((page, pageIndex) => (
          <section key={page.id} data-page={page.id} className="cc-page" aria-label={page.label}>
            {/* The cascade restarts on each page, but the second page starts a beat later, so a
                reader who opens straight onto it still sees it settle rather than find it
                already there. */}
            {/* `--cc-count` is what lets the exit cascade run in reverse: the delay counts down
                from it, so the last tile leaves first. It has to be the real count because the
                page's length changes with the reader's roles and the education accordion. */}
            <div className="cc-grid" style={{ ['--cc-page-i' as string]: pageIndex, ['--cc-count' as string]: page.tiles.length }}>
              {page.tiles.map((tile, i) => renderTile(tile, i))}
            </div>
          </section>
        ))}
      </div>

      <nav className="cc-pager" aria-label={labels.pages} onTouchStart={onFlickStart} onTouchEnd={onFlickEnd} onWheel={onWheelPage}>
        {pages.map((page) => {
          const Icon = page.icon;
          return (
            <button
              key={page.id}
              type="button"
              aria-label={page.label}
              title={page.label}
              aria-current={activePage === page.id}
              data-solid={page.solid ? 'true' : undefined}
              onClick={() => scrollToPage(page.id)}
            >
              <Icon aria-hidden="true" />
            </button>
          );
        })}
      </nav>
      </>)}
      {pickerTile && <Picker tile={pickerTile} onBack={pickerBack} />}
      {panfiloOpen && (
        // Panfilo's input, as the Feed shows it, in the menu's glass at the TOP of the body — where an
        // iPhone's keyboard, rising from the bottom, leaves it in view. Sending closes the menu first
        // and then takes the member to the chat, once the menu's history step is gone.
        <div className="cc-picker cc-picker--panfilo" role="dialog" aria-label={createTile?.options.find((o) => o.id === 'journey')?.name} onClick={(e) => { if (e.target === e.currentTarget) pickerBack(); }}>
          <div className="cc-glass ui-liquid cc-panfilo-card">
            <Suspense fallback={<div className="cc-panfilo-loading" aria-hidden="true" />}>
              <PanfiloStartInput flush onLaunch={(go) => back.closeThen(go)} />
            </Suspense>
          </div>
        </div>
      )}
      </div>
    </CcContext.Provider>
  );
}

function Menu(props: ControlCenterProps & { back: BackDismiss }) {
  const { variant, onClose, labels } = props;
  const shellRef = useRef<HTMLDivElement>(null);
  const reduced = usePlatformReducedMotion();

  // The page behind must not scroll under a full-screen menu: the platform's counted scroll lock
  // (lib/scrollLock.ts) holds it while the phone menu is mounted, released with the exit animation.
  useScrollLock(variant === 'phone', 'ControlCenter');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    shellRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Transform only on the shell, never opacity: an ancestor with opacity < 1 (or a filter) would
  // become the glass tiles' backdrop root and they would stop blurring the page behind them. The
  // fading is done by the scrim (a sibling) and by each tile's own glass layers (the stylesheet).
  //
  // Two different motions, because iOS uses two (the owner, 2026-11-06: "fechamento e abertura
  // profissional"). Presenting is the platform's panel spring (lib/motion.ts): damped to a ~0.5%
  // overshoot, so it lands with weight but does not bounce, and looks settled in ~0.25s.
  // Dismissing is a 0.22s ease-in tween — a spring on the way out wobbles as it leaves — that
  // travels far enough to read as leaving rather than blinking out. It has to outlast the tiles'
  // own exit (≤ 0.2s, control-center.css): AnimatePresence keeps the tree mounted for exactly as
  // long as this runs, and the tiles would otherwise be cut off mid-leave.
  //
  // "Reduce motion" (the system's or the member's own switch) gets the menu at once, both ways:
  // nothing moves, and nothing lingers half-drawn either.
  const present = reduced ? { duration: 0 } : motionSprings.panel;
  const dismiss = reduced ? { duration: 0 } : { duration: 0.22, ease: [0.4, 0, 1, 1] as const };
  const fadeIn = reduced ? { duration: 0 } : { duration: 0.24, ease: [0.16, 1, 0.3, 1] as const };

  // False from the moment AnimatePresence starts unmounting until the exit above finishes: the only
  // window in which the tiles can be told to leave. The attribute goes on the shell, and the
  // animation it triggers is on each tile — never on an ancestor of one, so the glass keeps its
  // backdrop the whole way out.
  const leaving = !useIsPresent();

  if (variant === 'panel') {
    return (
      <>
        <div className="cc-dismiss" onClick={onClose} />
        <motion.div
          className="cc-panel-host"
          // From the rail it was opened from: a short slide in from the left, growing from that edge.
          initial={{ x: -16, scale: 0.96 }}
          animate={{ x: 0, scale: 1, transition: present }}
          exit={{ x: -12, scale: 0.96, transition: dismiss }}
        >
          <div ref={shellRef} className="cc-panel ui-liquid" role="dialog" aria-label={labels.menu} tabIndex={-1} data-leaving={leaving ? 'true' : undefined}>
            <Content {...props} reduced={reduced} />
          </div>
        </motion.div>
      </>
    );
  }

  return (
    <div className="cc-overlay" role="dialog" aria-modal="true" aria-label={labels.menu}>
      <motion.div
        className="cc-scrim"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: fadeIn }}
        // Ease-in, and the same 0.22s as the shell: the dim holds most of its weight while the glass
        // is still on screen and clears late, so the page does not flash back at full brightness
        // with the menu still visibly over it.
        exit={{ opacity: 0, transition: dismiss }}
        onClick={onClose}
      />
      <motion.div
        ref={shellRef}
        className="cc-shell"
        tabIndex={-1}
        data-leaving={leaving ? 'true' : undefined}
        // It arrives from below and slightly small — the reference's Control Center comes from the
        // edge it was summoned from, and this menu is summoned from the bar at the bottom of the
        // screen. It leaves the same way, downward and shrinking, so opening and closing are the
        // same gesture run in opposite directions rather than an entrance and a disappearance.
        initial={{ scale: 0.96, y: 24 }}
        animate={{ scale: 1, y: 0, transition: present }}
        exit={{ scale: 0.96, y: 18, transition: dismiss }}
      >
        <Content {...props} reduced={reduced} />
      </motion.div>
    </div>
  );
}

export function ControlCenter(props: ControlCenterProps) {
  // Back closes the menu instead of leaving the page under it (hooks/useGoBack.ts). Held here, not in
  // <Menu>, because it follows `open` — and <Menu> outlives `open` by the length of its exit.
  const back = useBackDismiss(props.open, props.onClose);
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{props.open && <Menu key={props.variant} {...props} back={back} />}</AnimatePresence>, document.body);
}
