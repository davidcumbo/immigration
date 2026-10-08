import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import { ChevronsUpDown, Languages, LogIn, Plus, Power } from 'lucide-react';
import { Avatar } from '../Avatar';
import { cn } from '../../lib/utils';
import type { CcItem, CcPage, CcTile } from './menuModel';
import './control-center.css';

/**
 * The platform menu, drawn like the iOS Control Center the owner supplied: a top bar with a
 * "+" and a power control, a status line, then pages of glass tiles on a four-column grid
 * (round buttons, a cluster of round buttons, pills, squares, tall pills) with the page pager
 * on the right edge. `phone` is a full-screen overlay over a blurred page; `panel` is the same
 * drawing in a floating glass card, for the desktop rail's "Mais".
 *
 * It renders what it is given (menuModel.ts decides the content) and owns only presentation:
 * the portal, the pager, and the open/close behaviour.
 */

export interface ControlCenterProps {
  open: boolean;
  variant: 'phone' | 'panel';
  pages: CcPage[];
  onClose: () => void;
  user?: { name: string; avatarUrl?: string } | null;
  /** The "+". Omitted when nobody is signed in, and the corner is left empty. */
  onCreate?: () => void;
  /** The power control: sign out when signed in, sign in otherwise. */
  onPower: () => void;
  signedIn: boolean;
  languageCode: string;
  labels: { menu: string; create: string; signOut: string; signIn: string; brand: string; pages: string };
  onPrefetch?: (to: string) => void;
}

interface Ctx {
  isActive: (to?: string) => boolean;
  close: () => void;
  prefetch?: (to: string) => void;
  scrollToPage: (id: string) => void;
}
const CcContext = createContext<Ctx | null>(null);
const useCc = () => {
  const ctx = useContext(CcContext);
  if (!ctx) throw new Error('Control Center tile rendered outside <ControlCenter>');
  return ctx;
};

/** One tap target: a route or an action, with the menu closing after it unless it is a toggle. */
function Target({ item, className, children, iconOnly, style }: { item: CcItem; className: string; children: React.ReactNode; iconOnly?: boolean; style?: React.CSSProperties }) {
  const cc = useCc();
  const active = cc.isActive(item.to);
  const done = () => { if (!item.keepOpen) cc.close(); };
  // A control with no visible words is named and given a tooltip; one with words is named by them.
  const naming = iconOnly ? { 'aria-label': item.label, title: item.label } : {};
  if (item.to) {
    const to = item.to;
    return (
      <Link
        to={to}
        className={className}
        style={style}
        aria-current={active ? 'page' : undefined}
        onClick={done}
        onMouseEnter={() => cc.prefetch?.(to)}
        onFocus={() => cc.prefetch?.(to)}
        onTouchStart={() => cc.prefetch?.(to)}
        {...naming}
      >
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={className} style={style} onClick={() => { item.onClick?.(); done(); }} {...naming}>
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

function ItemTile({ tile, style }: { tile: Extract<CcTile, { kind: 'pill' | 'pill2' | 'square' | 'round' }>; style?: React.CSSProperties }) {
  const cc = useCc();
  const active = cc.isActive(tile.to);
  const shape =
    tile.kind === 'square' ? 'cc-square' : tile.kind === 'round' ? 'cc-round' : cn('cc-pill', tile.kind === 'pill2' && 'cc-pill--half');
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
  const button = (item: CcItem, cls: 'cc-big' | 'cc-mini') => {
    const Icon = item.icon;
    return (
      <Target key={item.id} item={item} iconOnly className={cn(cls, cc.isActive(item.to) && 'cc-on')}>
        <Icon aria-hidden="true" />
        {item.dot && <span className="cc-dot" aria-hidden="true" />}
      </Target>
    );
  };
  return (
    <div className="cc-glass ui-liquid cc-cluster" role="group" aria-label={tile.label} style={style}>
      {tile.big.map((i) => button(i, 'cc-big'))}
      <div className="cc-mini-grid">{tile.mini.map((i) => button(i, 'cc-mini'))}</div>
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

function Content(props: ControlCenterProps) {
  const { pages, onClose, user, onCreate, onPower, signedIn, languageCode, labels, variant } = props;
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

  const PowerIcon = signedIn ? Power : LogIn;
  const ctx: Ctx = { isActive, close: onClose, prefetch: props.onPrefetch, scrollToPage };

  // On the phone the empty space around the tiles dismisses the menu, as in the reference.
  const dismissOnEmpty = (e: React.MouseEvent) => {
    if (variant !== 'phone') return;
    if (!(e.target as HTMLElement).closest('.cc-glass, .cc-glyph, .cc-pager button, .cc-status')) onClose();
  };

  return (
    <CcContext.Provider value={ctx}>
      <div className="cc-top">
        {onCreate ? (
          <button type="button" className="cc-glyph" aria-label={labels.create} onClick={() => { onCreate(); onClose(); }}>
            <Plus aria-hidden="true" />
          </button>
        ) : <span className="cc-glyph" aria-hidden="true" />}
        <button type="button" className="cc-glyph" aria-label={signedIn ? labels.signOut : labels.signIn} onClick={() => { onPower(); onClose(); }}>
          <PowerIcon aria-hidden="true" />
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

function Menu(props: ControlCenterProps) {
  const { variant, onClose, labels } = props;
  const shellRef = useRef<HTMLDivElement>(null);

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
  // become the glass tiles' backdrop root and they would stop blurring the page behind them.
  //
  // Two different motions, because iOS uses two. Presenting is a spring — it overshoots a hair and
  // settles, which is what reads as "physical". Dismissing is an ease-in tween: a spring on the way
  // out wobbles as it leaves, which reads as sloppy, and iOS gets out of the way faster than it
  // arrives. `bounce`/`visualDuration` rather than raw stiffness/damping: they say the intent — how
  // long it looks like it takes, and how springy — instead of two numbers that have to be solved
  // backwards into that.
  //
  // The dismiss travels a real distance (0.28s, and far enough to read as leaving) because the old
  // one did not: it nudged 10px over 0.2s and then the whole thing blinked out of existence, which
  // is what made the menu look stuck on rather than dismissed. It also has to outlast the tiles'
  // own exit — AnimatePresence keeps the tree mounted for exactly as long as this runs, so if it
  // finished first the tiles would be cut off mid-leave.
  const present = { type: 'spring' as const, visualDuration: 0.44, bounce: 0.2 };
  const dismiss = { duration: 0.28, ease: [0.36, 0, 0.66, -0.2] as const };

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
          initial={{ x: -24, scale: 0.96 }}
          animate={{ x: 0, scale: 1, transition: present }}
          exit={{ x: -20, scale: 0.94, transition: dismiss }}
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
        animate={{ opacity: 1, transition: { duration: 0.3, ease: [0.32, 0.72, 0, 1] } }}
        // The dim holds most of its weight while the glass is still on screen and clears late, so
        // the page does not flash back at full brightness with the menu still visibly over it.
        exit={{ opacity: 0, transition: { duration: 0.26, ease: [0.4, 0, 0.9, 1] } }}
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
        initial={{ scale: 0.92, y: 34 }}
        animate={{ scale: 1, y: 0, transition: present }}
        exit={{ scale: 0.9, y: 46, transition: dismiss }}
      >
        <Content {...props} />
      </motion.div>
    </div>
  );
}

export function ControlCenter(props: ControlCenterProps) {
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{props.open && <Menu key={props.variant} {...props} />}</AnimatePresence>, document.body);
}
