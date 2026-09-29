import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { animate, motion, useTransform, type MotionValue } from 'motion/react';
import { Link } from 'react-router-dom';
import { X, Compass } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { recordPathSignal } from '../../lib/paths/signals';
import { pathActions, type PathActionContext } from '../../lib/paths/deepLinks';
import type { ContextualPath, PathSummary } from '../../lib/paths/types';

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
 * The right-side Path drawer, opened from the Shorts viewer with a swipe-right gesture.
 *
 * Design contract:
 *   * Full-cover on mobile (`inset-0`), 420px right-anchored on desktop — the reader is
 *     inside a scroll-snap vertical feed on their phone, so half-a-screen would leave the
 *     Short competing with the Path for attention on a device that has no room for both.
 *   * Backdrop is a SIBLING of the sheet, not its parent — same rule as NewsPreviewModal
 *     and StoryLightbox: as a parent the backdrop's exit fade multiplies into the sheet
 *     and closing reads as a flat fade rather than the sheet sliding out.
 *   * Escape closes; body-scroll locked while open (the swipe-vertical feed underneath is
 *     the browser scroller, and unlocked scroll would drag it too).
 *   * Portal to `document.body` — rendered inside the ShortCard the drawer would inherit
 *     that card's `absolute inset-0` stacking and get clipped by its rounded corners.
 *
 * Fallback chain:
 *   * `contextual.found === true` → single card for THIS short's Path (destination match).
 *   * else `myPaths[0]` → the viewer's HIGH-confidence personalized Path (deliberately
 *     announced with different wording — "based on your activity" — so the two states
 *     are visibly distinct).
 *   * else this component is never rendered by the parent; the parent's own gate
 *     decides whether to open the drawer at all, matching the "no match → nothing"
 *     product decision.
 */

interface ShortPathDrawerProps {
  /** Present when there's a Path that matches THIS specific short. */
  contextual: ContextualPath;
  /** The viewer's own HIGH-confidence Paths, used as the fallback when contextual has none. */
  myPaths: PathSummary[];
  /** True once the drag committed (or the rail button was pressed) — the panel rests open. */
  open: boolean;
  /** True only while a finger is actively dragging — used to disable pointer capture here. */
  dragging: boolean;
  /**
   * The panel's horizontal offset in px: `panelWidth` = closed, `0` = open.
   *
   * A MotionValue, not a number prop, on purpose. The parent writes to it on every
   * pointermove; if this were a plain prop each write would re-render this whole subtree
   * and the panel would lag the finger. As a MotionValue it drives the transform directly
   * on the DOM node, so the drag is composited on the GPU and never touches React.
   */
  x: MotionValue<number>;
  onClose: () => void;
}

export function ShortPathDrawer({
  contextual, myPaths, open, dragging, x, onClose,
}: ShortPathDrawerProps) {
  const { t, language } = useLanguage();

  // Backdrop opacity tracks the panel's position, so a half-finished drag reads as
  // half-committed. Derived from the same MotionValue — also off the render path.
  const backdropOpacity = useTransform(x, (value) => {
    const width = shortPathPanelWidth();
    return Math.max(0, Math.min(1, 1 - value / width));
  });

  // The panel is mounted for as long as the card is active, so `open` changing is what
  // animates it — not a mount. Springs from wherever the drag left it, so there is never
  // a jump between letting go and settling.
  //
  // On the FIRST run it snaps instead of animating: the panel is already parked correctly
  // at mount, and springing it "into" a position it is already in produced a visible
  // twitch every time scrolling made a new card active.
  const settled = useRef(false);
  useEffect(() => {
    if (dragging) return; // the finger owns the position; do not fight it
    const width = shortPathPanelWidth();
    const target = open ? 0 : width;
    if (!settled.current) {
      settled.current = true;
      x.set(target);
      return;
    }
    const controls = animate(x, target, { type: 'spring', damping: 30, stiffness: 320 });
    return () => controls.stop();
  }, [open, dragging, x]);

  // The single Path we're going to render. Contextual wins; else fall back to the viewer's
  // most-confident personalized Path. The parent already checked that at least one exists
  // before mounting us, but defend against a race where both drain between mount and paint.
  const contextualHit = contextual.found && contextual.path ? contextual.path : null;
  const fallbackHit = !contextualHit && myPaths.length > 0 ? myPaths[0] : null;
  const activePath = contextualHit ?? fallbackHit;

  // Escape closes; body scroll locked so the vertical scroll-snap feed underneath doesn't
  // start dragging when the reader flicks inside the drawer.
  //
  // Gated on `open`, NOT on mount: the drawer is now resident for the whole time the card
  // is active (parked off-screen), so locking on mount would freeze the feed's vertical
  // scroll permanently.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (typeof document === 'undefined' || !activePath) return null;

  const title = language === 'en' ? activePath.title_pt || activePath.title_en : activePath.title_pt;
  const stageLabels = contextualHit
    ? (contextual.stages ?? [])
        .map((stage) => (language === 'en' ? stage.title_en : stage.title_pt))
        .filter(Boolean)
    : [];

  // Deep-link chips into real HIMMIH modules (Jobs / Housing / Specialists / …) — same
  // module-crossing action set the long-video page uses, so a swipe-right on a short and
  // a scroll-below on a long video route to the same destinations for the same Path.
  const actionContext: PathActionContext = {
    country: activePath.destination_country ?? null,
    city: activePath.destination_city ?? null,
    industry: activePath.industry ?? null,
  };
  const actions = pathActions(activePath.type, actionContext);

  return createPortal(
    <div
      // z-[140] is deliberate and load-bearing. The Shorts viewer is itself a modal at
      // z-[120] with its own close button at z-[130], and this drawer is opened FROM
      // inside it — so anything below 130 renders underneath the video and reads as a
      // dimmed ghost behind the backdrop. 140 puts it above both while staying under
      // the app's genuinely top-level dialogs (150+), which must always win.
      className="fixed inset-0 z-[140] flex justify-end"
      // Resident but inert when closed: the whole overlay ignores the pointer unless the
      // panel is actually open, so a parked drawer never blocks the video, the action rail
      // or the drag that opens it.
      style={{ touchAction: 'pan-y', pointerEvents: open ? 'auto' : 'none' }}
      aria-hidden={!open}
    >
      {/* Backdrop dims in proportion to the panel's position — derived from the same
          MotionValue, so it tracks the finger without a re-render. */}
      <motion.button
        type="button"
        aria-label={t('close') || 'Fechar'}
        className="absolute inset-0 bg-black/70"
        onClick={onClose}
        style={{ opacity: backdropOpacity, pointerEvents: open ? 'auto' : 'none' }}
        tabIndex={open ? 0 : -1}
      />

      <motion.div
        role="dialog"
        aria-modal={open}
        aria-labelledby="short-path-title"
        // Position comes straight from the MotionValue the parent writes on every
        // pointermove. No `animate` prop, no transition: motion writes the transform to
        // the DOM directly, so the panel is GPU-composited and tracks the hand exactly the
        // way a native scroll does. The spring only runs on release, driven imperatively
        // by `animate()` in the effect above.
        style={{
          x,
          // Promotes the panel to its own compositor layer up front, so the first frame of
          // a drag doesn't pay for layer creation — the usual cause of a stutter on the
          // very first pixel of movement.
          willChange: 'transform',
          pointerEvents: open ? 'auto' : 'none',
        }}
        className={cn(
          // The platform's liquid card as a right-edge drawer (surface.css `ui-liquid-dialog`).
          'ui-liquid-dialog ui-liquid-dialog--drawer relative w-full sm:w-[420px] h-full',
          'flex flex-col overflow-y-auto',
        )}
      >
          {/* Header. Sticky so long stage lists don't push the close control out of view
              on a phone. Same top-strip pattern the news modal uses. Glass, not a solid
              strip: it blurs the list scrolling under it. */}
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 p-4 border-b border-border backdrop-blur-xl">
            <span className="flex items-center gap-1.5 text-xs font-bold text-accent min-w-0">
              <Compass size={12} className="shrink-0" />
              <span className="truncate">
                {contextualHit
                  ? t('pathsExploreTopic') || 'Explorar este tema'
                  : t('pathsBasedOnActivity') || 'Com base na tua atividade'}
              </span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('close') || 'Fechar'}
              className="w-8 h-8 shrink-0 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <div className="p-5">
            {/* Title block. Icon + name + optional stage labels — mirrors ContextualPathCard
                so a reader who saw it on a long video recognises the shape here. */}
            <div className="flex items-start gap-3">
              {activePath.icon && (
                <span aria-hidden="true" className="text-2xl leading-none mt-0.5 shrink-0">
                  {activePath.icon}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h2 id="short-path-title" className="ui-section-label">
                  {title}
                </h2>
                {stageLabels.length > 0 && (
                  <p className="text-xs font-bold text-muted-foreground mt-1 line-clamp-2">
                    {stageLabels.join(' · ')}
                  </p>
                )}
                {activePath.destination_country && !contextualHit && (
                  // Only shown on the fallback branch: the reader knows their own recent
                  // activity, but a summary of what "based on your activity" boils down to
                  // is more informative than a naked title.
                  <p className="text-xs font-bold text-muted-foreground mt-1">
                    {activePath.destination_country}
                  </p>
                )}
              </div>
            </div>

            {/* Primary CTA — opens the Path detail page. Signal fires before navigation so
                the CTR denominator/numerator both stamp with surface='shorts', and the
                admin sees Path opens from the Shorts channel as their own counter. */}
            <Link
              to={`/paths/${activePath.slug}`}
              onClick={() =>
                recordPathSignal({ type: 'path_contextual_open', pathId: activePath.id }, 'shorts')
              }
              className="ui-pill ui-pill--primary ui-pill--keep-label mt-5 w-full font-semibold text-xs rounded-sm transition-all active:scale-95 hover:opacity-90"
            >
              {t('pathsExplorePath') || 'Explorar'}
            </Link>

            {/* Cross-module action chips. Same set as PathActions, inlined here rather
                than nesting that component so the drawer stays one file and the actions
                report surface='shorts' consistently. */}
            {actions.length > 0 && (
              <div className="mt-6">
                <h3 className="ui-section-label">
                  {t('pathsTakeAction') || 'Passar à ação'}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {actions.map((action) => (
                    <Link
                      key={action.key}
                      to={action.href}
                      onClick={() => {
                        recordPathSignal(
                          { type: 'path_action_click', pathId: activePath.id },
                          'shorts',
                        );
                        recordPathSignal(
                          { type: action.signalType, pathId: activePath.id, intentType: activePath.type },
                          'shorts',
                        );
                      }}
                      className="ui-pill ui-pill--keep-label text-foreground rounded-sm transition-all active:scale-95 hover:border-accent/30"
                    >
                      <span aria-hidden="true">{action.icon}</span>
                      <span className="truncate">{t(action.labelKey) || action.key}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
      </motion.div>
    </div>,
    document.body,
  );
}
