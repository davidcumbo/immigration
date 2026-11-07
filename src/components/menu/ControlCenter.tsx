import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { ChevronsUpDown, Languages, LogIn, Plus, X } from 'lucide-react';
import { Avatar } from '../Avatar';
import { usePlatformReducedMotion } from '../ui/PlatformMotion';
import { motionSprings } from '../../lib/motion';
import { useBackDismiss, type BackDismiss } from '../../hooks/useGoBack';
import { cn } from '../../lib/utils';
import type { CcItem, CcPage, CcTile } from './menuModel';
import './control-center.css';

/**
 * The platform menu, drawn like the iOS Control Center the owner supplied: a top bar with the
 * "+" (or a visitor's "Entrar") and the close button, a status line, then pages of glass tiles
 * on a four-column grid (round buttons, clusters of four round buttons, pills, squares, tall
 * pills) with the page pager on the right edge. `phone` is a full-screen overlay over a blurred
 * page; `panel` is the same drawing in a floating glass card, for the desktop rail's "Mais".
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
  /** The top-left "+", for a member. */
  onCreate?: () => void;
  /** The top-left "Entrar", for a visitor — shown when there is no `onCreate`. */
  onSignIn?: () => void;
  languageCode: string;
  labels: { menu: string; close: string; create: string; signIn: string; brand: string; pages: string };
  onPrefetch?: (to: string) => void;
}

interface Ctx extends BackDismiss {
  isActive: (to?: string) => boolean;
  close: () => void;
  prefetch?: (to: string) => void;
}
const CcContext = createContext<Ctx | null>(null);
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

  if (tile.kind === 'round') {
    const Icon = tile.icon;
    return (
      <Target item={tile} className={className} style={style} iconOnly>
        <Icon aria-hidden="true" />
        {tile.dot && <span className="cc-dot" aria-hidden="true" />}
      </Target>
    );
  }
  return (
    <Target item={tile} className={className} style={style}>
      <Disc item={tile} />
      <Words item={tile} chevrons={tile.kind === 'square' ? Boolean(tile.chevrons) : false} />
      {tile.chevrons && tile.kind !== 'square' && <ChevronsUpDown className="cc-chev" aria-hidden="true" />}
    </Target>
  );
}

function ClusterTile({ tile, style }: { tile: Extract<CcTile, { kind: 'cluster' }>; style?: React.CSSProperties }) {
  const cc = useCc();
  return (
    <div className="cc-glass ui-liquid cc-cluster" role="group" aria-label={tile.label} style={style}>
      {tile.items.map((item) => {
        const Icon = item.icon;
        return (
          <Target key={item.id} item={item} iconOnly className={cn('cc-big', cc.isActive(item.to) && 'cc-on')}>
            <Icon aria-hidden="true" />
            {item.dot && <span className="cc-dot" aria-hidden="true" />}
          </Target>
        );
      })}
    </div>
  );
}

function TallTile({ tile, style }: { tile: Extract<CcTile, { kind: 'tall' }>; style?: React.CSSProperties }) {
  const Icon = tile.icon;
  return (
    <button
      type="button"
      className={cn('cc-glass ui-liquid cc-tall', tile.fill > 0.33 && 'cc-filled')}
      style={{ ...style, ['--cc-level' as string]: tile.fill }}
      aria-label={tile.label}
      title={tile.label}
      onClick={tile.onClick}
    >
      <span className="cc-tall-fill" aria-hidden="true" />
      {tile.badge && <span className="cc-tall-badge" aria-hidden="true">{tile.badge}</span>}
      <span className="cc-tall-icon"><Icon aria-hidden="true" /></span>
    </button>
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

function Content(props: ControlCenterProps & { back: BackDismiss }) {
  const { pages, onClose, user, onCreate, onSignIn, languageCode, labels, variant, back } = props;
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

  // Which page is in the middle of the screen: the pager lights its icon.
  const ids = pages.map((p) => p.id).join(',');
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

  const ctx: Ctx = { isActive, close: onClose, prefetch: props.onPrefetch, holdsStep: back.holdsStep, closeThen: back.closeThen };

  // On the phone the empty space around the tiles dismisses the menu, as in the reference.
  const dismissOnEmpty = (e: React.MouseEvent) => {
    if (variant !== 'phone') return;
    if (!(e.target as HTMLElement).closest('.cc-glass, .cc-pager button, .cc-status')) onClose();
  };

  return (
    <CcContext.Provider value={ctx}>
      {/* The two corners. Left: the one thing to DO — a member's "+", a visitor's "Entrar", in words.
          Right: the way out, an X in its own glass disc. Sign out is not up here any more (it is a
          named tile on the second page): the bare power glyph that stood in this corner was the
          control most easily taken for "close". */}
      <div className="cc-top">
        {onCreate ? (
          <button type="button" className="cc-glass ui-liquid cc-corner" aria-label={labels.create} title={labels.create} onClick={() => back.closeThen(onCreate)}>
            <Plus aria-hidden="true" />
          </button>
        ) : onSignIn ? (
          <button type="button" className="cc-glass ui-liquid cc-corner cc-corner--word" onClick={() => back.closeThen(onSignIn)}>
            <LogIn aria-hidden="true" />
            <span>{labels.signIn}</span>
          </button>
        ) : <span className="cc-corner" aria-hidden="true" />}
        <button type="button" className="cc-glass ui-liquid cc-corner" aria-label={labels.close} title={labels.close} onClick={onClose}>
          <X aria-hidden="true" />
        </button>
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

      <div ref={scrollRef} className="cc-scroll" onClick={dismissOnEmpty}>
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

      <nav className="cc-pager" aria-label={labels.pages}>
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
            <Content {...props} />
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
        <Content {...props} />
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
