import { useEffect, useRef } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { createPortal } from 'react-dom';
import { animate, motion, useTransform, type MotionValue } from 'motion/react';
import { Link } from 'react-router-dom';
import {
  X, Compass, ChevronRight, Briefcase, Building2, Home, Users, Newspaper,
  MessageSquare, CalendarDays, GraduationCap, Clapperboard, Wrench, MapPin,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { recordPathSignal } from '../../lib/paths/signals';
import {
  sectionHref, signalForItem,
  type ShortHub, type ShortHubItem, type ShortHubType,
} from '../../lib/paths/shortHub';
import { VerifiedBadge } from '../VerifiedBadge';
import { mediaSrc } from '../../lib/platform';

/**
 * The panel's rendered width in px — the single source of truth for "fully parked".
 *
 * MUST track the panel's own `w-full sm:w-[420px]` classes exactly. They disagreed once
 * (this measured `min(420, innerWidth)` while the CSS used a 640px breakpoint) and on any
 * screen between 420 and 640 the panel parked short of its own width, leaving a permanent
 * sliver of it stuck to the right edge — visible as a flicker while scrolling the feed.
 * `640` is Tailwind's `sm` breakpoint; if that class changes, change this with it.
 */
export function shortPathPanelWidth(): number {
  if (typeof window === 'undefined') return 420;
  return window.innerWidth >= 640 ? 420 : window.innerWidth;
}

/**
 * The Paths panel of a Short: everything on the platform related to the video — the Path,
 * jobs, specialists, services, accommodation, community groups, articles, events,
 * scholarships, posts and other Shorts — opened with a sideways pull and closed the same way.
 *
 * Design contract:
 *   * Full-cover on mobile, 420px right-anchored on desktop. Backdrop is a SIBLING of the
 *     sheet (as in NewsPreviewModal), so closing reads as the sheet sliding out.
 *   * Closes by swiping it back to the right (finger or mouse), the backdrop, the X, or Escape.
 *     The close drag is axis-locked like the open drag: a vertical gesture scrolls the list.
 *   * Data arrives from the parent (`useShortHub`), which only asks once the panel is being
 *     opened. This component never fetches.
 *   * Every list is a run of `ui-row` rows with hairlines — the platform's dialog list
 *     format — never boxed cards. Skeletons have the rows' own shape.
 *   * Portal to `document.body`: inside the ShortCard it would inherit that card's stacking
 *     and be clipped by its rounded corners.
 */

interface ShortPathDrawerProps {
  hub: ShortHub | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  /** True once the drag committed (or the rail button was pressed) — the panel rests open. */
  open: boolean;
  /** True only while the OPENING drag (owned by ShortCard) is in progress. */
  dragging: boolean;
  /**
   * The panel's horizontal offset in px: `panelWidth` = closed, `0` = open. A MotionValue so
   * every drag frame writes the transform directly, off the React render path.
   */
  x: MotionValue<number>;
  onClose: () => void;
}

const SECTION_ICON: Record<ShortHubType, typeof Briefcase> = {
  job: Briefcase,
  business: Building2,
  service: Wrench,
  accommodation: Home,
  community_group: Users,
  blog_post: Newspaper,
  post: MessageSquare,
  event: CalendarDays,
  scholarship: GraduationCap,
  short: Clapperboard,
};

const SPRING = { type: 'spring', damping: 30, stiffness: 320 } as const;

export function ShortPathDrawer({
  hub, isLoading, isError, onRetry, open, dragging, x, onClose,
}: ShortPathDrawerProps) {
  const { t, language } = useLanguage();

  const backdropOpacity = useTransform(x, (value) => {
    const width = shortPathPanelWidth();
    return Math.max(0, Math.min(1, 1 - value / width));
  });

  // `open` changing is what animates the panel. Springs from wherever a drag left it. The
  // first run snaps instead: the panel is already parked, and springing it "into" place
  // produced a visible twitch every time scrolling made a new card active.
  const settled = useRef(false);
  useEffect(() => {
    if (dragging) return;
    const width = shortPathPanelWidth();
    const target = open ? 0 : width;
    if (!settled.current) {
      settled.current = true;
      x.set(target);
      return;
    }
    const controls = animate(x, target, SPRING);
    return () => controls.stop();
  }, [open, dragging, x]);

  // Escape closes; the document is held by the platform's counted scroll lock (lib/scrollLock.ts)
  // while open so the vertical feed underneath does not move when the reader flicks inside the
  // panel. Gated on `open`, not on mount: the panel stays resident (parked off-screen) while its
  // card is active. The lock depends on `open` only — never on onClose — so a parent re-render
  // cannot re-run it; the viewer around this drawer holds its own token.
  useScrollLock(open, 'ShortPathDrawer');
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // --- Swipe right to close -------------------------------------------------------------
  // Same physics as the opening pull, mirrored: the first ~8px decide the axis; horizontal
  // and rightward claims the gesture and the panel follows the finger; release past a third
  // of the width, or a rightward flick, closes — otherwise it springs back open.
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeDrag = useRef<{
    x: number; y: number; axis: 'undecided' | 'horizontal' | 'vertical';
    width: number; lastX: number; lastT: number; velocity: number; pointerId: number;
  } | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const node = panelRef.current;
    if (!node) return;

    const begin = (clientX: number, clientY: number, time: number, pointerId = -1) => {
      if (!openRef.current) return;
      closeDrag.current = {
        x: clientX, y: clientY, axis: 'undecided', width: shortPathPanelWidth(),
        lastX: clientX, lastT: time, velocity: 0, pointerId,
      };
    };
    const move = (clientX: number, clientY: number, time: number): boolean => {
      const st = closeDrag.current;
      if (!st) return false;
      const dx = clientX - st.x;
      const dy = clientY - st.y;
      if (st.axis === 'undecided') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return false;
        // Only a RIGHTWARD horizontal pull is a close; leftward or vertical belongs to the list.
        st.axis = Math.abs(dx) > Math.abs(dy) && dx > 0 ? 'horizontal' : 'vertical';
      }
      if (st.axis !== 'horizontal') return false;
      const dt = time - st.lastT;
      if (dt > 0) st.velocity = (clientX - st.lastX) / dt;
      st.lastX = clientX;
      st.lastT = time;
      x.set(Math.max(0, Math.min(st.width, dx)));
      return true;
    };
    const finish = () => {
      const st = closeDrag.current;
      closeDrag.current = null;
      if (!st || st.axis !== 'horizontal') return;
      const travelled = x.get();
      if (travelled > st.width / 3 || st.velocity > 0.5) {
        onCloseRef.current(); // the `open` effect springs it the rest of the way out
      } else {
        animate(x, 0, SPRING);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      begin(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (move(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp) && e.cancelable) e.preventDefault();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      begin(e.clientX, e.clientY, e.timeStamp, e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const st = closeDrag.current;
      if (move(e.clientX, e.clientY, e.timeStamp) && st && st.pointerId >= 0) {
        try { node.setPointerCapture(st.pointerId); } catch { /* not fatal */ }
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const st = closeDrag.current;
      if (st && st.pointerId >= 0) {
        try { node.releasePointerCapture(st.pointerId); } catch { /* gone */ }
      }
      // A drag that moved the panel must not also count as a click on the row under it.
      if (st?.axis === 'horizontal') {
        const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
        node.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => node.removeEventListener('click', swallow, { capture: true }), 0);
      }
      finish();
    };

    node.addEventListener('touchstart', onTouchStart, { passive: true });
    node.addEventListener('touchmove', onTouchMove, { passive: false });
    node.addEventListener('touchend', finish, { passive: true });
    node.addEventListener('touchcancel', finish, { passive: true });
    node.addEventListener('pointerdown', onPointerDown);
    node.addEventListener('pointermove', onPointerMove);
    node.addEventListener('pointerup', onPointerUp);
    return () => {
      node.removeEventListener('touchstart', onTouchStart);
      node.removeEventListener('touchmove', onTouchMove);
      node.removeEventListener('touchend', finish);
      node.removeEventListener('touchcancel', finish);
      node.removeEventListener('pointerdown', onPointerDown);
      node.removeEventListener('pointermove', onPointerMove);
      node.removeEventListener('pointerup', onPointerUp);
    };
  }, [x]);

  if (typeof document === 'undefined') return null;

  const destination = hub?.context?.destination ?? null;
  const destinationName = destination?.name ?? null;
  const sections = hub?.sections ?? [];
  const path = hub?.path?.path ?? null;
  const stages = (hub?.path?.stages ?? [])
    .map((stage) => (language === 'en' ? stage.title_en || stage.title_pt : stage.title_pt))
    .filter(Boolean);
  const basisLabel = hub?.basis === 'publisher'
    ? t('shortHubBasisPublisher') || 'Com base em quem publicou'
    : hub?.basis === 'popular'
      ? t('shortHubBasisPopular') || 'Novidades na plataforma'
      : null;
  const hasContent = Boolean(path) || Boolean(hub?.publisher) || sections.length > 0;

  const onItemClick = (item: ShortHubItem) => {
    recordPathSignal({ type: signalForItem(item.t), countryId: destination?.id ?? null }, 'shorts');
    onClose();
  };

  return createPortal(
    <div
      // z-[140]: above the Shorts viewer (z-[120]) and its close button (z-[130]), under the
      // app's genuinely top-level dialogs (150+).
      className="fixed inset-0 z-[140] flex justify-end"
      style={{ pointerEvents: open ? 'auto' : 'none' }}
      aria-hidden={!open}
    >
      <motion.button
        type="button"
        aria-label={t('close') || 'Fechar'}
        /* Light frost (guide backdrop 3px) — same family as the topic chat header —
           so the Short behind stays visible (owner 2026-11-19). Not bg-black/70. */
        className="short-path-scrim absolute inset-0"
        onClick={onClose}
        style={{ opacity: backdropOpacity, pointerEvents: open ? 'auto' : 'none' }}
        tabIndex={open ? 0 : -1}
      />

      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal={open}
        aria-labelledby="short-path-title"
        style={{
          x,
          willChange: 'transform',
          // The list scrolls vertically; horizontal gestures are ours (swipe to close).
          touchAction: 'pan-y',
          pointerEvents: open ? 'auto' : 'none',
          // Notch clearance on the head only — never pad the shell bottom: that left a black
          // strip of the backdrop under the glass on phones (owner, 2026-11-15).
          paddingTop: 'env(safe-area-inset-top)',
        }}
        className={cn(
          // Phone: stretch to the fixed overlay (inset-0). `h-full` opts out of surface.css
          // `max-height: calc(100dvh - 24px)` on .ui-liquid-dialog — that 24px was the black
          // strip under the Path glass (owner, 2026-11-15). Desktop: 420px right drawer.
          // `short-path-panel`: same glass as the group topic chat header (topicChatSkin.css).
          // `ui-liquid--dark`: white words + discs in every look (Claro / Escuro / Mono / Pink)
          // — this panel sits on a Short, so theme ink would vanish (owner 2026-11-19).
          'ui-liquid-dialog ui-liquid-dialog--drawer ui-liquid--dark short-path-panel absolute inset-y-0 right-0 h-full w-full sm:w-[420px]',
          // Important: surface.css sets drawer radius with higher specificity than utilities.
          '!rounded-none sm:!rounded-l-[var(--ui-radius)]',
          'flex flex-col overflow-hidden',
        )}
      >
        {/* The platform's sheet head, unchanged (owner: the header is always the platform's
            current design): title centred, round control right. */}
        <div className="ui-sheet-head">
          {/* One line, always: a wrapped title would grow the head past its 58px. */}
          <h2 id="short-path-title" className="ui-section-label max-w-full truncate">
            {t('shortHubTitle') || 'Relacionado com este vídeo'}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('close') || 'Fechar'} className="ui-control">
            <X size={18} />
          </button>
        </div>

        {/* No scrollbar chrome — phone must not show a track; desktop Path list scrolls the same.
            Home-indicator clearance lives on the list, so the glass still paints to the edge. */}
        <div className="scrollbar-hide flex-1 overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {/* Context: what the panel is about, and honestly on what basis. */}
          {(destinationName || basisLabel) && (
            <div className="flex flex-wrap items-center gap-2 px-4 pb-2 pt-1">
              {destinationName && (
                <span className="ui-chip ui-chip--sm ui-chip--accent">
                  <MapPin size={12} aria-hidden="true" />
                  {(t('shortHubAbout') || 'Sobre {country}').replace('{country}', destinationName)}
                </span>
              )}
              {basisLabel && <span className="text-xs font-semibold text-muted-foreground">{basisLabel}</span>}
            </div>
          )}

          {isLoading && !hub ? (
            <HubSkeleton />
          ) : isError && !hub ? (
            <div className="px-6 py-12 text-center">
              {/* Errors are always red text — never a red fill (owner's rule). */}
              <p className="text-sm font-semibold text-error">{t('shortHubError') || 'Não foi possível carregar.'}</p>
              <button type="button" onClick={onRetry} className="ui-pill mt-4">
                {t('shortHubRetry') || 'Tentar de novo'}
              </button>
            </div>
          ) : !hasContent ? (
            <p className="px-6 py-12 text-center text-sm font-semibold text-muted-foreground">
              {t('shortHubEmpty') || 'Ainda não há nada na plataforma ligado a este vídeo.'}
            </p>
          ) : (
            <>
              {path && (
                <section className="mt-2">
                  <h3 className="ui-section-label px-4">{t('shortHubYourPath') || 'Caminho sugerido'}</h3>
                  <Link
                    to={`/paths/${path.slug}`}
                    onClick={() => {
                      recordPathSignal({ type: 'path_contextual_open', pathId: path.id }, 'shorts');
                      onClose();
                    }}
                    className="ui-row ui-row--media hover:bg-foreground/5"
                  >
                    <span className="ui-row-thumb flex items-center justify-center text-xl" aria-hidden="true">
                      {path.icon || <Compass size={18} />}
                    </span>
                    <span className="min-w-0">
                      <span className="ui-row-title block truncate">
                        {language === 'en' ? path.title_en || path.title_pt : path.title_pt}
                      </span>
                      {stages.length > 0 && (
                        <span className="ui-row-desc block truncate">{stages.join(' · ')}</span>
                      )}
                    </span>
                    <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
                  </Link>
                </section>
              )}

              {sections.map((section) => {
                const Icon = SECTION_ICON[section.key];
                const more = sectionHref(section.key, destinationName, hub?.context?.city);
                return (
                  <section key={section.key} className="mt-4">
                    <div className="flex items-center justify-between gap-3 px-4">
                      <h3 className="ui-section-label">
                        {t(`shortHubSection_${section.key}`) || section.key}
                      </h3>
                      {more && (
                        <Link to={more} onClick={onClose} className="text-xs font-bold text-accent hover:underline">
                          {t('shortHubSeeAll') || 'Ver todos'}
                        </Link>
                      )}
                    </div>
                    <div className="divide-y divide-border">
                      {section.items.map((item) => (
                        <Link
                          key={`${item.t}:${item.id}`}
                          to={item.link}
                          onClick={() => onItemClick(item)}
                          className="ui-row ui-row--media hover:bg-foreground/5"
                        >
                          <span className={cn('ui-row-thumb flex items-center justify-center text-muted-foreground',
                            item.t === 'business' && 'ui-row-thumb--round')}>
                            {item.thumbnail
                              ? <img src={mediaSrc(item.thumbnail)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                              : <Icon size={18} aria-hidden="true" />}
                          </span>
                          <span className="min-w-0">
                            <span className="ui-row-title line-clamp-2">{item.title}</span>
                            <ItemDescription item={item} />
                          </span>
                          <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  </section>
                );
              })}

              {hub?.publisher && (
                <section className="mt-4">
                  <h3 className="ui-section-label px-4">{t('shortHubPublishedBy') || 'Publicado por'}</h3>
                  <Link
                    to={hub.publisher.link}
                    onClick={() => { recordPathSignal({ type: 'specialist_view' }, 'shorts'); onClose(); }}
                    className="ui-row ui-row--media hover:bg-foreground/5"
                  >
                    <span className="ui-row-thumb ui-row-thumb--round flex items-center justify-center text-muted-foreground">
                      {hub.publisher.logo
                        ? <img src={mediaSrc(hub.publisher.logo)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                        : <Building2 size={18} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0">
                      <span className="ui-row-title flex items-center gap-1 truncate">
                        <span className="truncate">{hub.publisher.name}</span>
                        {hub.publisher.verified && (
                          <VerifiedBadge size={15} label={t('shortHubVerified') || 'Verificado'} />
                        )}
                      </span>
                      {hub.publisher.category && <span className="ui-row-desc block truncate">{hub.publisher.category}</span>}
                    </span>
                    <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
                  </Link>
                </section>
              )}
            </>
          )}

          <p className="mt-6 px-4 text-center text-xs font-semibold text-muted-foreground sm:hidden">
            {t('shortHubSwipeHint') || 'Desliza para a direita para fechar'}
          </p>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}

/** One line under the title: where, then what — whatever the item actually carries. */
function ItemDescription({ item }: { item: ShortHubItem }) {
  const where = [item.city, item.country].filter(Boolean).join(', ');
  const line = [where, item.category].filter(Boolean).join(' · ') || item.summary;
  if (!line) return null;
  return <span className="ui-row-desc block truncate">{line}</span>;
}

/** Shaped like the rows it stands in for: a section label, then media rows. */
function HubSkeleton() {
  return (
    <div aria-hidden="true" className="animate-pulse">
      {[0, 1].map((section) => (
        <div key={section} className="mt-4">
          <div className="mx-4 h-3 w-24 rounded bg-foreground/10" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="ui-row ui-row--media">
              <span className="ui-row-thumb bg-foreground/10" />
              <span className="min-w-0 space-y-2">
                <span className="block h-3.5 w-3/4 rounded bg-foreground/10" />
                <span className="block h-3 w-1/2 rounded bg-foreground/10" />
              </span>
              <span />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
