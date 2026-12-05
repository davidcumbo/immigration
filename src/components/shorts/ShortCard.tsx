import React, { useCallback, useEffect, useRef, useState } from 'react';
import { animate, useMotionValue } from 'motion/react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  Bookmark, Compass, EyeOff, Flag, Heart, Loader2, MessageCircle, MoreVertical, Plus, Repeat2, Send,
  UserPlus, Volume2, VolumeX, X,
} from 'lucide-react';
import { ReactionIcon } from '../ui/ReactionIcon';
import { ApprovedStamp } from '../ui/ApprovedStamp';
import { useAuth } from '../../lib/AuthContext';
import { useAccompanyRelationship } from '../../hooks/useAccompanyRelationship';
import { useToast } from '../../lib/ToastContext';
import { dismissSavePrompt, promptSaveToCollection } from '../../lib/savePrompt';
import { REPORT_REASONS } from '../../lib/reportReasons';
import { useLanguage } from '../../lib/LanguageContext';
import { formatShortCount } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import {
  recordShortEngagement,
  reportShort,
  setShortNotInterested,
  shortsErrorMessage,
  toggleShortLike,
  toggleShortRepost,
  toggleShortSave,
} from '../../lib/shortsClient';
import { Avatar } from '../Avatar';
import { commentIdFromSearch } from '../../lib/commentMentions';
import { blogMentionsFromPlainText } from '../../lib/blogMentions';
import { CommentSection } from '../CommentSection';
import { RichTextBody } from '../RichTextBody';
import { ShortPlayer } from './ShortPlayer';
import { ShortPathDrawer, shortPathPanelWidth } from './ShortPathDrawer';
import { unlockShortVideoSound } from '../../lib/shortsVideoPool';
import { queueToggleWrite } from '../../lib/shortsToggleWrites';
import { usePathsConfigState, useShortHub } from '../../hooks/usePaths';
import { recordPathSignal } from '../../lib/paths/signals';
import { cn } from '../../lib/utils';
import { useDoubleTap } from '../../lib/doubleTap';
import { siteUrl } from '../../lib/platform';
import { shareSheet } from '../../lib/shareSheet';
import { useShortsChromeIdle, useShortsEdgeToEdge } from './ShortsChromeIdle';
import { ShortAdOverlay } from '../ads/ShortAdOverlay';
import type { AdSlotChoice } from '../../lib/ads/types';
import './shortChrome.css';

interface ShortCardProps {
  short: ShortFeedItem;
  token: ShortPlaybackToken | undefined;
  /** In-stream IMAGE banner from the ads engine (ShortAdOverlay). */
  overlayAd?: AdSlotChoice | null;
  viewerId?: string | null;
  /** The mint request for this short failed — retryable, with a button. */
  tokenFailed?: boolean;
  /** The server answered and declined to mint for THIS short: it is not playable. */
  tokenRefused?: boolean;
  /** The feed gave up re-minting on its own; same overlay and button as `tokenFailed`. */
  tokenStalled?: boolean;
  /** The server could not decide yet; the feed is asking again (telemetry only). */
  tokenUndecided?: boolean;
  onRetryToken?: () => void;
  /** Lets the feed discard and re-mint a token the media request rejected. */
  onPlaybackError?: (shortId: string) => void;
  /** The player's token watchdog: the active card has had no token and no verdict for a while. */
  onTokenStall?: (shortId: string) => void;
  isActive: boolean;
  isNear: boolean;
  /** The card the viewer is about to swipe to — the only one allowed to prefetch. */
  isNext?: boolean;
  muted: boolean;
  onToggleMuted: () => void;
  surface: ShortsSurface;
  /** Lets the feed drop a short the viewer hid, without waiting for a refetch. */
  onDismiss: (shortId: string) => void;
  onCountsChange: (shortId: string, patch: Partial<ShortFeedItem>) => void;
  /** Forwarded to the player: the clip finished, so the feed moves to the next card. */
  onPlaybackComplete?: () => void;
}

/**
 * Action button down the right-hand rail.
 *
 * Bare glyph, no disc behind it — the reference screenshot has a solid white icon sitting
 * directly on the video with its count in bold underneath, and nothing framing either.
 * What keeps them readable over bright footage is the shadow, not a background: a tight
 * dark edge on the glyph and the same two-layer halo the caption uses on the number.
 * (The liquid-glass material stays where it was asked for — the comment bar, the back
 * control and the play button — all of which are surfaces rather than glyphs.)
 *
 * A tap on the count is a tap on its button. The count used to sit outside the button, so a
 * thumb landing on the number, just under the icon, did nothing at all. The button's target
 * reaches down over it with an empty ::after, which takes taps and no space: the markup and
 * every pixel of the rail stay as they were (index.css sizes `#root button.h-11` to 40 px on
 * /shorts, 44 px in the modal; a restructured button would have moved the whole rail).
 *
 * `placeholder` keeps a slot whose button is not available yet: same size, invisible, inert
 * and hidden from assistive tech. The rail is anchored at the bottom, so a button arriving
 * late pushed every button above it 52 px up, under a thumb already on its way to one of them
 * (measured on a fresh load: the tap meant for "Gostar" landed on the sound toggle).
 */
/**
 * How long the name and caption stay over a Short before they clear when the shared idle
 * chrome is not in play (tests / no provider). Live /shorts uses ShortsChromeIdle instead
 * (same 3.2 s as the Feed stories strip).
 */
export const CAPTION_VISIBLE_MS = 4000;

function RailButton({
  label, active, onClick, children, count, placeholder = false,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  count?: number;
  placeholder?: boolean;
}) {
  const { language } = useLanguage();
  const hasCount = typeof count === 'number';
  return (
    <div
      className={cn('flex flex-col items-center gap-1', placeholder && 'invisible')}
      aria-hidden={placeholder || undefined}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        disabled={placeholder}
        tabIndex={placeholder ? -1 : undefined}
        className={cn(
          'flex h-11 w-11 items-center justify-center rounded-full bg-transparent',
          'text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]',
          'transition-transform active:scale-90',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
          // Down over the count (2 px of overlap plus its ~19 px line), never into the next item.
          hasCount && "relative after:absolute after:inset-x-0 after:top-0 after:-bottom-[22px] after:content-['']",
          active && 'text-accent'
        )}
      >
        {children}
      </button>
      {hasCount && (
        <span className="-mt-0.5 fs-13 font-normal tabular-nums text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
          {formatShortCount(count, language)}
        </span>
      )}
    </div>
  );
}

/**
 * A touch or press that begins on a control is first a tap on that control. The card's drag
 * used to claim it after 8 px of leftward roll — a right thumb on the rail rolls exactly like
 * that — and its preventDefault then cost the tap its click on iOS. From a control the pull has
 * to be deliberate before it becomes the Paths gesture: longer, and clearly sideways.
 */
const CONTROLS = 'button, a, input, textarea, select, label, [role="button"]';
function startsOnControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(CONTROLS) !== null;
}
/** Travel before a drag decides its axis: from the bare video, and from a control. */
const DRAG_DECIDE_PX = 8;
const DRAG_DECIDE_FROM_CONTROL_PX = 24;

export function ShortCard({
  short, token, tokenFailed, tokenRefused, tokenStalled, tokenUndecided, onRetryToken, onPlaybackError, onTokenStall,
  isActive, isNear, isNext, muted, onToggleMuted, surface, onDismiss, onCountsChange,
  onPlaybackComplete, overlayAd = null, viewerId = null,
}: ShortCardProps) {
  // Flush chrome when Navbar/BottomNav are not in the way: the /shorts route hides them,
  // and ShortViewerModal covers them (edgeToEdge on its ShortsChromeIdleProvider). Without
  // that flag the modal left a dead band above the tab bar the reader cannot see.
  const location = useLocation();
  const edgeToEdge = useShortsEdgeToEdge();
  const immersive = edgeToEdge || location.pathname.startsWith('/shorts');
  const { user, session } = useAuth();
  const { t, language } = useLanguage();
  const { addToast } = useToast();

  const { id: routeShortId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const focusCommentId = commentIdFromSearch(searchParams.get('comment'));
  const [comments, setComments] = useState(
    () => Boolean(focusCommentId && routeShortId === short.id),
  );

  useEffect(() => {
    if (focusCommentId && routeShortId === short.id) setComments(true);
  }, [focusCommentId, routeShortId, short.id]);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Following the author is the person-to-person Acompanhar — one relation for everyone,
  // a specialist's page being their profile (2026-10-23) — through the hook every accompany
  // control shares. The feed already said whether this reader accompanies them
  // (`viewer_following`), so the card asks nothing; that answer stays the card's own — a Home
  // or viral row carries the Worker's cached viewer vector, up to ten minutes old — and never
  // becomes what the author's profile or a search row believes without asking.
  const isOwnShort = user?.id === short.author_user_id;
  const { isAccompanying, busy: accompanyBusy, accompany: accompanyAuthor } = useAccompanyRelationship(
    short.author_user_id,
    surface,
    { includeCounts: false, seed: { following: short.viewer_following }, displayName: short.page_name },
  );

  // --- Idle chrome (Feed stories softness) + caption fallback -----------------------
  /**
   * With ShortsChromeIdleProvider: after ~3.2 s quiet, hideable controls leave the canvas
   * (top↑ / bottom↓ / right→); avatar, repost and share stay. Overlays that need the chrome
   * (comments, menu, Paths) force it back. Without a provider (unit tests), the caption still
   * clears alone after CAPTION_VISIBLE_MS as before.
   */
  const idleChrome = useShortsChromeIdle();
  const [captionVisible, setCaptionVisible] = useState(true);
  const captionTimerRef = useRef<number | null>(null);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const revealCaption = useCallback(() => {
    setCaptionVisible(true);
    if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
    if (expandedRef.current) return;
    captionTimerRef.current = window.setTimeout(() => setCaptionVisible(false), CAPTION_VISIBLE_MS);
  }, []);

  useEffect(() => {
    if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
    if (!isActive || expanded) {
      setCaptionVisible(true);
      return;
    }
    captionTimerRef.current = window.setTimeout(() => setCaptionVisible(false), CAPTION_VISIBLE_MS);
    return () => {
      if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
    };
  }, [isActive, expanded]);

  // --- Swipe-right Paths panel ------------------------------------------------------
  //
  // ZERO network while scrolling (owner, 2026-10-06: "os paths só são carregados quando
  // abram"). A card becoming active asks for nothing. The hub is requested at the first
  // pixel of a deliberate sideways pull — so it is usually already arriving while the panel
  // slides in — or when the Compass button is pressed. Once requested it stays requested
  // for this card, and useShortHub answers repeats from memory (30 min) and the browser's
  // HTTP cache before the Worker's shared cache is even consulted.
  const [pathDrawer, setPathDrawer] = useState(false);
  /** Idle hide — except while a sheet/drawer needs the controls on screen. */
  const chromeHidden = idleChrome && !comments && !menu && !reporting && !pathDrawer && !expanded;
  const chromeRight = cn('short-chrome', 'short-chrome--right', chromeHidden && 'short-chrome--idle');
  const chromeBottom = cn('short-chrome', 'short-chrome--bottom', chromeHidden && 'short-chrome--idle');
  const [hubRequested, setHubRequested] = useState(false);
  const { config: pathsConfig, known: pathsConfigKnown } = usePathsConfigState();
  const hasPathToShow = Boolean(user) && pathsConfig.paths_enabled && pathsConfig.contextual_paths_enabled;
  // The compass's place in the rail is held for a signed-in reader until the Paths settings
  // have really answered (ShortsPage asks for them with the page, so they usually have before
  // the first card). An answer of "no Path" removes the slot from every card that is not on
  // screen at once, but the card being watched keeps it, invisible, until the reader leaves it:
  // nothing ever moves under a thumb, and every card after it has the same rail.
  const wantsPathSlot = Boolean(user) && (!pathsConfigKnown || hasPathToShow);
  const [pathSlotHeld, setPathSlotHeld] = useState(wantsPathSlot);
  if (wantsPathSlot && !pathSlotHeld) setPathSlotHeld(true);
  if (!wantsPathSlot && pathSlotHeld && !isActive) setPathSlotHeld(false);
  const holdsPathSlot = Boolean(user) && (wantsPathSlot || (pathSlotHeld && isActive));
  const shortHub = useShortHub(short.id, { enabled: hubRequested });

  const openPath = useCallback(() => {
    if (!hasPathToShow || pathDrawer) return;
    setHubRequested(true);
    setPathDrawer(true);
  }, [hasPathToShow, pathDrawer]);

  // The impression is recorded once the hub is known to carry a Path — the CTR denominator
  // is "the reader opened the panel and a Path was in it", stamped surface='shorts'.
  const impressionSent = useRef(false);
  const hubPathId = shortHub.hub?.path?.path?.id;
  useEffect(() => {
    if (!pathDrawer || !hubPathId || impressionSent.current) return;
    impressionSent.current = true;
    recordPathSignal({ type: 'path_contextual_impression', pathId: hubPathId }, 'shorts');
  }, [pathDrawer, hubPathId]);

  /**
   * Interactive horizontal drag that pulls the Path panel in from the right edge.
   *
   * A threshold-only "swipe detector" was the first attempt and it was wrong twice over:
   * it gave no feedback during the gesture (the panel just popped in once you crossed
   * 50px), and without pointer capture the `pointerup` landed on whatever element was
   * under the cursor at release — so a drag that started on the <video> and ended
   * anywhere else never reached this handler at all. That is why mouse drags did nothing.
   *
   * This version captures the pointer on down, so every move and the release all route
   * back here regardless of what the cursor passes over, and reports live progress so the
   * panel tracks the finger.
   *
   * Axis arbitration: the first few pixels decide. Until the drag is unambiguously
   * horizontal we do nothing and let the browser's vertical scroll-snap own the gesture;
   * once horizontal wins we take it and suppress the scroll for the rest of the drag.
   */
  const dragState = useRef<{
    x: number;
    y: number;
    axis: 'undecided' | 'horizontal' | 'vertical';
    /** It began on a button or link: only a deliberate pull becomes the Paths gesture. */
    fromControl: boolean;
    pointerId: number;
    width: number;
    /** Last few samples, for the flick check on release. */
    lastX: number;
    lastT: number;
    velocity: number;
  } | null>(null);

  /**
   * The panel's horizontal offset in px, as a MotionValue rather than React state.
   *
   * This is the difference between a drag that feels like scrolling and one that stutters.
   * A `useState` here re-runs the component and reconciles the whole card subtree on every
   * pointermove — at 120Hz that is 120 renders a second and the panel visibly lags the
   * finger. A MotionValue writes straight to the element's transform, off the React render
   * path entirely, so the panel is composited on the GPU and tracks the hand exactly the
   * way a native scroll does.
   *
   * `panelWidth` = fully closed (off-screen right), 0 = fully open.
   */
  // Initialised to the real parked position, NOT a sentinel. Starting at an arbitrary
  // large number meant the very first effect run animated the panel from far off-screen
  // into place — a transition nobody asked for that was visible as a twitch each time a
  // new card became active while scrolling.
  const drawerX = useMotionValue(shortPathPanelWidth());
  const [dragging, setDragging] = useState(false);

  const measurePanel = useCallback(shortPathPanelWidth, []);

  // Re-park on rotate/resize. The panel's width is viewport-derived, so a device rotation
  // while it is closed would otherwise leave it parked at the OLD width — i.e. partly on
  // screen — until the next drag corrected it.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      if (!pathDrawer && !dragging) drawerX.set(shortPathPanelWidth());
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [pathDrawer, dragging, drawerX]);

  // Everything the gesture needs, in refs, so the native listeners below never have to be
  // torn down and re-attached when a callback identity changes mid-drag.
  // The comment sheet and the options menu live inside the card: a sideways scroll of the
  // sheet's emoji row is not a pull for the Path panel.
  const sheetOpen = comments || menu;
  const gestureDeps = useRef({ hasPathToShow, pathDrawer, openPath, sheetOpen });
  gestureDeps.current = { hasPathToShow, pathDrawer, openPath, sheetOpen };

  /** Shared drag core, driven by either a touch or a mouse stream. */
  const beginDrag = useCallback((clientX: number, clientY: number, time: number, fromControl: boolean) => {
    const { hasPathToShow: can, pathDrawer: isOpen, sheetOpen: covered } = gestureDeps.current;
    if (!can || isOpen || covered) return;
    const width = measurePanel();
    drawerX.set(width);
    dragState.current = {
      x: clientX, y: clientY, axis: 'undecided', fromControl, pointerId: -1,
      width, lastX: clientX, lastT: time, velocity: 0,
    };
  }, [measurePanel, drawerX]);

  /** Returns true once the gesture is ours, so the caller knows to preventDefault. */
  const moveDrag = useCallback((clientX: number, clientY: number, time: number): boolean => {
    const st = dragState.current;
    if (!st) return false;
    const dx = clientX - st.x;
    const dy = clientY - st.y;

    // Decide the axis once, after ~8px of travel — enough to tell a deliberate sideways
    // pull from the first pixels of a vertical flick. From a control it takes 24px and a
    // clearly sideways line, so a tap that rolls a little stays a tap (see startsOnControl).
    if (st.axis === 'undecided') {
      const decideAt = st.fromControl ? DRAG_DECIDE_FROM_CONTROL_PX : DRAG_DECIDE_PX;
      if (Math.abs(dx) < decideAt && Math.abs(dy) < decideAt) return false;
      const sideways = st.fromControl ? Math.abs(dx) > 2 * Math.abs(dy) : Math.abs(dx) > Math.abs(dy);
      // Only a LEFTWARD pull opens the panel (it comes in from the right edge).
      st.axis = sideways && dx < 0 ? 'horizontal' : 'vertical';
      if (st.axis === 'horizontal') {
        setDragging(true); // one render, at claim time only
        // Start loading now, while the finger is still pulling: by the time the panel is
        // open the answer is usually there (or already in cache).
        setHubRequested(true);
      }
    }
    if (st.axis !== 'horizontal') return false;

    // Velocity in px/ms. Used on release so a fast flick opens even when it did not travel
    // far — the same forgiveness a native scroll has.
    const dt = time - st.lastT;
    if (dt > 0) st.velocity = (clientX - st.lastX) / dt;
    st.lastX = clientX;
    st.lastT = time;

    // Dragging LEFT pulls the panel in from the right edge. Clamped so it can neither
    // overshoot open nor be pushed further closed than it already is.
    drawerX.set(Math.max(0, Math.min(st.width, st.width + dx)));
    return true;
  }, [drawerX]);

  /**
   * Abandon the gesture and snap the panel back, without opening.
   *
   * Used when the feed starts scrolling underneath us: the reader is changing Short, not
   * asking for a Path, and the panel must not so much as twitch in response.
   */
  const cancelDrag = useCallback(() => {
    const st = dragState.current;
    dragState.current = null;
    if (!st) return;
    if (st.axis === 'horizontal') {
      setDragging(false);
      animate(drawerX, st.width, { type: 'spring', damping: 30, stiffness: 320 });
    }
  }, [drawerX]);

  const finishDrag = useCallback(() => {
    const st = dragState.current;
    dragState.current = null;
    if (!st || st.axis !== 'horizontal') return;
    setDragging(false);

    // Open if it travelled past a third of the way, OR if it was released as a fast
    // leftward flick. Distance alone punishes a quick confident gesture; velocity alone
    // fires on a twitch. Together they behave the way a scroll does.
    const revealed = st.width - drawerX.get();
    const opened = revealed > st.width / 3 || st.velocity < -0.5;

    // Spring from wherever the finger left it, so there is no jump between drag and settle.
    animate(drawerX, opened ? 0 : st.width, { type: 'spring', damping: 30, stiffness: 320 });
    if (opened) gestureDeps.current.openPath();
  }, [drawerX]);

  /**
   * NATIVE touch listeners, attached with `{ passive: false }`.
   *
   * This is the whole reason the gesture did nothing on a phone. React registers its
   * `onTouchMove` as a PASSIVE listener, which means `preventDefault()` inside a React
   * touch handler is silently ignored — and inside this `overflow-y-auto` scroll-snap feed
   * the browser then claims the gesture as a scroll and cancels the pointer stream
   * mid-drag. `touch-action: pan-y` narrows what the browser will claim but does not
   * guarantee we keep receiving events once it starts arbitrating.
   *
   * Attaching by hand lets us call `preventDefault()` the moment the drag is decided to be
   * horizontal, which definitively takes the gesture from the scroller for its duration.
   */
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return; // ignore pinch/multi-touch entirely
      const touch = e.touches[0];
      beginDrag(touch.clientX, touch.clientY, e.timeStamp, startsOnControl(e.target));
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      // Claim the gesture the instant it is ours — otherwise the scroll-snap container
      // takes it and our stream dies.
      if (moveDrag(touch.clientX, touch.clientY, e.timeStamp) && e.cancelable) {
        e.preventDefault();
      }
    };

    node.addEventListener('touchstart', onTouchStart, { passive: true });
    node.addEventListener('touchmove', onTouchMove, { passive: false });
    node.addEventListener('touchend', finishDrag, { passive: true });
    node.addEventListener('touchcancel', finishDrag, { passive: true });
    return () => {
      node.removeEventListener('touchstart', onTouchStart);
      node.removeEventListener('touchmove', onTouchMove);
      node.removeEventListener('touchend', finishDrag);
      node.removeEventListener('touchcancel', finishDrag);
    };
  }, [beginDrag, moveDrag, finishDrag]);

  /**
   * The feed scrolling is an unambiguous "I am changing Short, not opening a Path".
   *
   * The axis test already refuses to claim a mostly-vertical gesture, but it decides on
   * the first 8px — a drag that starts sideways and turns into a scroll would otherwise
   * keep the panel half-out while the feed moves underneath it. Listening to the scroller
   * itself catches that case at the source: any scroll aborts the drag outright and springs
   * the panel closed, so it can never appear except as the result of a deliberate sideways
   * pull that stayed sideways.
   */
  useEffect(() => {
    const node = sectionRef.current;
    const scroller = node?.closest('.snap-y') as HTMLElement | null;
    if (!scroller) return;
    scroller.addEventListener('scroll', cancelDrag, { passive: true });
    return () => scroller.removeEventListener('scroll', cancelDrag);
  }, [cancelDrag]);

  // Mouse path, kept on React's pointer events. Desktop has no scroll-arbitration problem
  // to fight, and pointer capture is the cleaner way to survive the cursor leaving the card.
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return; // touch is handled natively above
    beginDrag(e.clientX, e.clientY, e.timeStamp, startsOnControl(e.target));
    if (dragState.current) dragState.current.pointerId = e.pointerId;
  }, [beginDrag]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const claimed = moveDrag(e.clientX, e.clientY, e.timeStamp);
    const st = dragState.current;
    if (claimed && st && st.pointerId >= 0) {
      try { (e.currentTarget as HTMLElement).setPointerCapture(st.pointerId); } catch { /* not fatal */ }
    }
  }, [moveDrag]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const st = dragState.current;
    if (st && st.pointerId >= 0) {
      try { (e.currentTarget as HTMLElement).releasePointerCapture(st.pointerId); } catch { /* gone */ }
    }
    finishDrag();
  }, [finishDrag]);

  // Escape/route-change safety: if the reader scrolls to a neighbour (isActive → false)
  // while the drawer is open, close it. Otherwise the drawer stays anchored to a Path
  // whose short is no longer on screen.
  useEffect(() => {
    if (!isActive && pathDrawer) setPathDrawer(false);
  }, [isActive, pathDrawer]);

  const requireAuth = useCallback(() => {
    if (user) return true;
    addToast(t('signInToAccessFeatures'), 'error');
    return false;
  }, [user, addToast, t]);

  /**
   * Like and save are optimistic: the new state shows the moment the finger lifts, and stays
   * on screen while the write is out. They used to swap the icon for a spinner until the
   * server answered, which hid the new state; on a slow connection the reader saw no heart,
   * tapped again, and that second tap undid the first. The writes go out in tap order, per
   * Short, and only a failure that leaves the server holding something else than the
   * reader's last choice puts the screen back (lib/shortsToggleWrites.ts).
   */
  const onLike = useCallback(() => {
    if (!requireAuth()) return;
    const before = short.viewer_liked;
    const next = !before;
    const restore = { viewer_liked: before, likes_count: short.likes_count };
    onCountsChange(short.id, {
      viewer_liked: next,
      likes_count: Math.max(0, short.likes_count + (next ? 1 : -1)),
    });
    queueToggleWrite(`like:${short.id}`, before, next, (state) => toggleShortLike(short.id, state), {
      onLatestFailed: (error) => {
        onCountsChange(short.id, restore);
        addToast(shortsErrorMessage(error), 'error');
      },
    });
  }, [requireAuth, short, onCountsChange, addToast]);

  // A double tap on the Short likes: it never takes the like away, and on a Short
  // already liked it only stamps again.
  const [stampReplays, setStampReplays] = useState(0);
  const likeByDoubleTap = useDoubleTap(useCallback(() => {
    if (short.viewer_liked) setStampReplays((count) => count + 1);
    else onLike();
  }, [short.viewer_liked, onLike]));
  const onCardClick = useCallback((event: React.MouseEvent) => {
    revealCaption();
    likeByDoubleTap(event);
  }, [revealCaption, likeByDoubleTap]);

  const onRepost = useCallback(() => {
    if (!requireAuth()) return;
    const before = !!short.viewer_reposted;
    const next = !before;
    const count = short.reposts_count ?? 0;
    const restore = { viewer_reposted: before, reposts_count: count };
    onCountsChange(short.id, {
      viewer_reposted: next,
      reposts_count: Math.max(0, count + (next ? 1 : -1)),
    });
    queueToggleWrite(`repost:${short.id}`, before, next, (state) => toggleShortRepost(short.id, state), {
      onLatestFailed: (error) => {
        onCountsChange(short.id, restore);
        addToast(shortsErrorMessage(error), 'error');
      },
    });
  }, [requireAuth, short, onCountsChange, addToast]);

  const onSave = useCallback(() => {
    if (!requireAuth()) return;
    const before = short.viewer_saved;
    const next = !before;
    const restore = { viewer_saved: before, saves_count: short.saves_count };
    onCountsChange(short.id, {
      viewer_saved: next,
      saves_count: Math.max(0, short.saves_count + (next ? 1 : -1)),
    });
    queueToggleWrite(`save:${short.id}`, before, next, (state) => toggleShortSave(short.id, state), {
      // Only the save the reader ended on offers the collection (or takes the offer back).
      onLatestDone: () => {
        if (next) promptSaveToCollection({ type: 'short', targetId: short.id });
        else dismissSavePrompt({ type: 'short', targetId: short.id });
      },
      onLatestFailed: (error) => {
        onCountsChange(short.id, restore);
        addToast(shortsErrorMessage(error), 'error');
      },
    });
  }, [requireAuth, short, onCountsChange, addToast]);

  const onFollow = useCallback(async () => {
    if (!requireAuth()) return;
    try {
      await accompanyAuthor();
      // The row keeps the answer too, so a card drawn again from it starts out right.
      onCountsChange(short.id, { viewer_following: true });
      // "Followed after watching" is one of the strongest quality signals there is, so it
      // is reported explicitly rather than inferred from the follower table later.
      void recordShortEngagement(short.id, [{ type: 'followed' }], surface);
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    }
  }, [requireAuth, accompanyAuthor, short.id, onCountsChange, addToast, surface]);

  const onShare = useCallback(async () => {
    const url = siteUrl(`/shorts/${short.id}`);
    try {
      const outcome = await shareSheet({ title: short.page_name ?? 'Short', url });
      // The viewer dismissed the share sheet. Not an error worth reporting.
      if (outcome === 'dismissed') return;
      if (outcome === 'unavailable') {
        await navigator.clipboard.writeText(url);
        addToast(t('urlCopied'), 'success');
      }
      onCountsChange(short.id, { shares_count: short.shares_count + 1 });
      void recordShortEngagement(short.id, [{ type: 'shared' }], surface);
    } catch {
      // The clipboard refused. Not an error worth reporting.
    }
  }, [short, addToast, t, onCountsChange, surface]);

  const onNotInterested = useCallback(async () => {
    if (!requireAuth()) return;
    setMenu(false);
    try {
      await setShortNotInterested(short.id, true);
      onDismiss(short.id);
      addToast(t('shortsHidden'), 'success');
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    }
  }, [requireAuth, short.id, onDismiss, addToast, t]);

  const onReport = useCallback(async (reason: string) => {
    if (!requireAuth()) return;
    setReporting(false);
    setMenu(false);
    try {
      await reportShort(short.id, reason);
      onDismiss(short.id);
      addToast(t('shortsReported'), 'success');
    } catch (error) {
      addToast(shortsErrorMessage(error), 'error');
    }
  }, [requireAuth, short.id, onDismiss, addToast, t]);

  const onVisitPage = useCallback(() => {
    void recordShortEngagement(short.id, [{ type: 'profile_visit' }], surface);
  }, [short.id, surface]);

  const caption = short.caption ?? '';
  const isLongCaption = caption.length > 90;

  return (
    <section
      data-always-dark
      className="relative h-full w-full snap-start snap-always overflow-hidden bg-black [-webkit-tap-highlight-color:transparent]"
      aria-roledescription="Short"
      // Any tap anywhere on the card brings the name and caption back for a few seconds, and two
      // quick ones like it (lib/doubleTap.ts).
      // On the CLICK, not on the finger going down: the caption holds a link, and when a
      // link becomes visible during a touch iOS WebKit treats that touch as a hover and
      // sends no click at all — the first tap on any button after a second of watching
      // only brought the caption back. An onClick (bubble phase), not onClickCapture: React
      // gives an element with onClick a native no-op onclick, and that is what makes iOS
      // send a click for a tap on the bare video inside ShortViewerModal, which is portalled
      // to <body> where React's own listeners do not count for WebKit. No preventDefault or
      // stopPropagation: this only observes the tap, it never takes it.
      onClick={onCardClick}
      aria-label={short.caption || `Short de ${short.page_name ?? 'uma página'}`}
      // touch-action:pan-y so the browser's native vertical scroll-snap keeps working;
      // the pointer handler below only tracks horizontal intent. Without this, a firm
      // horizontal drag would swallow the vertical gesture underneath.
      ref={sectionRef}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <ApprovedStamp active={short.viewer_liked} replays={stampReplays} />
      {/* Media stage: top of the screen down to just above the comment pill — never behind it. */}
      <div
        data-testid="short-media-stage"
        className={cn(
          'absolute inset-x-0 top-0 z-0 overflow-hidden bg-black',
          // 3.5rem ≈ comment pill + hair of margin; 7.125rem also clears BottomNav.
          immersive
            ? 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))]'
            : 'bottom-[calc(7.125rem+env(safe-area-inset-bottom))]',
          'md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]',
        )}
      >
        <ShortPlayer
          short={short}
          token={token}
          tokenFailed={tokenFailed}
          tokenRefused={tokenRefused}
          tokenStalled={tokenStalled}
          tokenUndecided={tokenUndecided}
          onRetryToken={onRetryToken}
          onPlaybackError={onPlaybackError}
          onTokenStall={onTokenStall}
          isActive={isActive}
          isNear={isNear}
          isNext={isNext}
          muted={muted}
          surface={surface}
          // Pause the video while any overlay steals focus. Same principle as when the
          // comment sheet is open: the reader is no longer looking at the video.
          pauseOverride={pathDrawer || comments}
          onPlaybackComplete={onPlaybackComplete}
        />
      </div>

      {/* Right-hand action rail. Bottom offset clears the floating BottomNav pill
          (mobile only — it's `md:hidden`) plus the safe-area inset on top of that;
          desktop has no BottomNav so it only needs the inset (normally 0). */}
      <div
        data-short-rail=""
        className={cn(
          'absolute right-2 z-20 flex flex-col items-center gap-3 md:bottom-[calc(4rem+env(safe-area-inset-bottom))]',
          immersive
            ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))]'
            : 'bottom-[calc(9.125rem+env(safe-area-inset-bottom))]',
        )}
      >
        {/* The creator, at the head of the rail, with the follow control tucked into the
            lower edge of their avatar — the arrangement the reference screenshot uses.
            The badge disappears once you follow, so the rail never offers an action that
            has already been taken. */}
        <div className="relative mb-2">
          <Link
            to={`/profile/${short.author_user_id}`}
            onClick={onVisitPage}
            aria-label={short.page_name ?? 'Página'}
            className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <Avatar
              src={short.page_logo_url}
              alt={short.page_name ?? ''}
              className="h-11 w-11 rounded-full border-2 border-white"
            />
          </Link>

          {!isOwnShort && !isAccompanying && (
            <button
              type="button"
              onClick={onFollow}
              disabled={accompanyBusy}
              aria-label={t('accompany') || 'Acompanhar'}
              className="absolute -bottom-2.5 left-1/2 flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-black shadow-[0_1px_4px_rgba(0,0,0,0.35)] transition-transform active:scale-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              {accompanyBusy
                ? <Loader2 size={13} strokeWidth={3} className="animate-spin" />
                : <Plus size={16} strokeWidth={3.2} />}
            </button>
          )}
        </div>

        {/* Sound toggle, right above "Gostar". On every card, not only the active one: the
            sound setting is the feed's, so it means the same on any card, and drawing it only
            once the card became active pushed the whole rail up under a moving thumb. */}
        {/* Idle: sound/like/save leave to the right as one block so avatar→repost stays tight. */}
        <div className={cn('flex flex-col items-center gap-3', chromeRight)}>
          <RailButton
            label={muted ? 'Ativar som' : 'Desativar som'}
            active={!muted}
            // Turning sound ON has to unlock the video elements inside this very tap: the
            // browser grants audible playback per element and only during a user gesture,
            // so doing it here is what lets the NEXT Shorts start with sound on their own.
            onClick={() => {
              if (muted) unlockShortVideoSound();
              onToggleMuted();
            }}
          >
            {muted ? <VolumeX size={26} strokeWidth={2.2} /> : <Volume2 size={26} strokeWidth={2.2} />}
          </RailButton>

          <RailButton
            label={short.viewer_liked ? 'Remover gosto' : 'Gostar'}
            active={short.viewer_liked}
            onClick={onLike}
            count={short.likes_count}
          >
            {/* Filled, not outlined — the reference's glyphs are solid white shapes, and the
                liked state turns that same solid shape to the accent colour. */}
            <ReactionIcon kind="like" active={short.viewer_liked}><Heart size={32} strokeWidth={1.5} className={cn('fill-current', short.viewer_liked && 'text-accent')} /></ReactionIcon>
          </RailButton>

          {/* Comments are NOT here any more — they moved under the caption, where the count
              reads beside the icon. Leaving a second entry point in the rail would be two
              controls for one action sitting a thumb's width apart. */}

          <RailButton
            label={short.viewer_saved ? 'Remover dos guardados' : 'Guardar'}
            active={short.viewer_saved}
            onClick={onSave}
            count={short.saves_count}
          >
            <ReactionIcon kind="save" active={short.viewer_saved}><Bookmark size={32} strokeWidth={1.5} className={cn('fill-current', short.viewer_saved && 'text-accent')} /></ReactionIcon>
          </RailButton>
        </div>

        {/* Repost + share stay on idle (the owner, 2026-11-10) — no short-chrome class. */}
        <RailButton
          label={short.viewer_reposted ? 'Remover repost' : t('repost') || 'Repostar'}
          active={!!short.viewer_reposted}
          onClick={onRepost}
          count={short.reposts_count ?? 0}
        >
          <ReactionIcon kind="repost" active={!!short.viewer_reposted}><Repeat2 size={30} strokeWidth={2.2} className={cn(short.viewer_reposted && 'text-accent')} /></ReactionIcon>
        </RailButton>

        <RailButton label="Partilhar" onClick={onShare} count={short.shares_count}>
          <Send size={30} strokeWidth={1.5} className="fill-current" />
        </RailButton>

        {/* Path + more leave to the right together under share. */}
        <div className={cn('flex flex-col items-center gap-3', chromeRight)}>
          {/* Path button — the button-based entry point for people who don't swipe
              (desktop mouse users, screen-reader users, keyboard nav). Visible and live only
              when there is something to show, so it never becomes a dead affordance; until the
              Paths settings have answered, its place is held by an invisible, inert slot so
              nothing above it moves when it arrives (see RailButton). The swipe-left gesture
              on the section itself is the primary way in on touch. */}
          {holdsPathSlot && (
            <RailButton
              label={t('pathsOpenPanel') || 'Ver Path'}
              active={pathDrawer}
              onClick={openPath}
              placeholder={!hasPathToShow}
            >
              <Compass size={26} strokeWidth={2.2} />
            </RailButton>
          )}

          <RailButton label="Mais opções" onClick={() => setMenu(true)}>
            <MoreVertical size={26} strokeWidth={2.2} />
          </RailButton>
        </div>
      </div>

      {overlayAd && (
        <ShortAdOverlay
          choice={overlayAd}
          viewerId={viewerId ?? session?.user?.id ?? null}
          isActive={isActive}
          className={cn(
            immersive
              ? 'bottom-[calc(7.25rem+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(10.5rem+env(safe-area-inset-bottom))]',
            'md:bottom-[calc(7.25rem+env(safe-area-inset-bottom))]',
          )}
        />
      )}

      {/* Author name + caption. Sits above the comment bar below, which is what the
          bottom offsets here clear — plus the floating BottomNav when this card is the
          viewer modal opened over a normal page rather than the /shorts surface. */}
      <div className={cn(
        'absolute inset-x-0 z-10 p-3 pb-3 pr-14 md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]',
        // Idle chrome slides it down; without a provider, the older caption-only fade still applies.
        chromeBottom,
        !idleChrome && (captionVisible
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 transition-opacity duration-500'),
        immersive
          ? 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))]'
          : 'bottom-[calc(6.625rem+env(safe-area-inset-bottom))]',
      )}>

        {/* Name only. The avatar and the follow control moved to the head of the rail on
            the right, so this line is the author's name sitting directly above their
            caption — the shape the reference screenshot uses. */}
        <div className="flex items-center gap-2">
          <Link
            to={`/profile/${short.author_user_id}`}
            onClick={onVisitPage}
            className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            {/* A tight dark halo rather than a soft drop-shadow: white text over video has
                no predictable background, and this is what keeps it crisp over a bright
                frame instead of dissolving into it. Two layers — a hard 2px edge for the
                letterforms and a wider, softer one to lift them off busy footage. */}
            {/* HIMMIH Business page name: smaller and not bold (owner, 2026-11-15). Ads
                advertiser names stay bold on ShortAdSlide — this line is organic Shorts only. */}
            <span className="text-xs font-normal text-white/90 [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
              {short.page_name ?? 'Página'}
            </span>
          </Link>

          {short.is_sponsored && (
            // Paid placement is labelled and is excluded from organic ranking server-side.
            <span className="rounded-full border border-white/30 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-white/85">
              Patrocinado
            </span>
          )}
        </div>

        {caption && (
          <p className="mt-1.5 max-w-xl whitespace-pre-wrap text-sm font-normal leading-[1.35] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
            {/*
              Plain text only — #hashtags paint pink via RichTextBody; never an HTML sink.
            */}
            <RichTextBody
              text={expanded || !isLongCaption ? caption : `${caption.slice(0, 90).trimEnd()}...`}
              blogMentions={blogMentionsFromPlainText(caption)}
              className="text-inherit"
            />
            {isLongCaption && (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="ml-1 text-xs font-black text-white/80 underline underline-offset-2"
              >
                {expanded ? 'menos' : 'mais'}
              </button>
            )}
          </p>
        )}

      </div>

      {/* Comment pill: dark translucent bar over the full-bleed video, flush near the
          bottom edge (reference viewer). Placeholder on the left; count on the right.
          Opens the same comment sheet the rail used to. */}
      <button
        type="button"
        onClick={() => setComments(true)}
        aria-label={`Comentários (${short.comments_count})`}
        data-testid="short-comment-pill"
        className={cn(
          'absolute inset-x-0 z-20 mx-3 flex min-h-11 items-center gap-2 rounded-full border border-white/15 bg-black/55 px-4 py-2.5 backdrop-blur-md',
          chromeBottom,
          // Low, close to the screen edge: only the safe-area inset and a hair of margin
          // under it, so the field sits almost flush at the bottom as in the reference.
          'md:bottom-[calc(0.25rem+env(safe-area-inset-bottom))]',
          immersive
            ? 'bottom-[calc(0.25rem+env(safe-area-inset-bottom))]'
            : 'bottom-[calc(3.875rem+env(safe-area-inset-bottom))]',
        )}
      >
        <span className="fs-14 font-medium text-white/65">Adicionar um comentário...</span>
        <span className="ml-auto flex items-center gap-1.5 fs-13 font-normal tabular-nums text-white">
          <MessageCircle size={16} strokeWidth={2.4} />
          {formatShortCount(short.comments_count, language)}
        </span>
      </button>

      {/* Overflow menu */}
      {menu && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/60" onClick={() => { setMenu(false); setReporting(false); }}>
          <div
            className="w-full rounded-t-sm border-t border-border bg-surface p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="ui-section-label">
                {reporting ? t('report') : t('shortsOptions')}
              </h2>
              <button
                type="button"
                onClick={() => { setMenu(false); setReporting(false); }}
                aria-label={t('close')}
                className="flex h-8 w-8 items-center justify-center rounded-sm text-muted-foreground hover:bg-surface-2 hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>

            {reporting ? (
              <div className="flex flex-col gap-1 pb-4">
                {REPORT_REASONS.map((reason) => (
                  <button
                    key={reason.code}
                    type="button"
                    onClick={() => onReport(reason.code)}
                    className="rounded-sm px-3 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-surface-2"
                  >
                    {t(reason.translationKey)}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-1 pb-4">
                <button
                  type="button"
                  onClick={onNotInterested}
                  className="flex items-center gap-3 rounded-sm px-3 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-surface-2"
                >
                  <EyeOff size={16} className="text-muted-foreground" />
                  {t('shortsNotInterested')}
                </button>
                <button
                  type="button"
                  onClick={() => setReporting(true)}
                  className="flex items-center gap-3 rounded-sm px-3 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-surface-2"
                >
                  <Flag size={16} className="text-muted-foreground" />
                  {t('report')}
                </button>
                <Link
                  to={`/profile/${short.author_user_id}`}
                  onClick={onVisitPage}
                  className="flex items-center gap-3 rounded-sm px-3 py-3 text-left text-sm font-semibold text-foreground transition-colors hover:bg-surface-2"
                >
                  <UserPlus size={16} className="text-muted-foreground" />
                  {t('shortsViewPage')}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Comments reuse the platform's existing sheet, threading and comment_likes. */}
      {comments && (
        <div className="absolute inset-0 z-40">
          <CommentSection
            postId={short.id}
            resourceType="short"
            session={session}
            glass
            focusCommentId={routeShortId === short.id ? focusCommentId : null}
            onClose={() => {
              setComments(false);
              if (focusCommentId && routeShortId === short.id) {
                const next = new URLSearchParams(searchParams);
                next.delete('comment');
                setSearchParams(next, { replace: true });
              }
            }}
            onCommentCountChange={(delta) =>
              onCountsChange(short.id, { comments_count: Math.max(0, short.comments_count + delta) })
            }
          />
        </div>
      )}

      {/* Right-side Path drawer. Portals to document.body (see ShortPathDrawer for why)
          and is gated on `pathDrawer`, so a neighbouring short becoming active
          (isActive→false) tears it down via the effect above. */}
      {/* Mounted for the whole time the active card has a Path to offer — NOT only while
          open. Mounting mid-drag was a visible hitch on the first pointermove (a whole
          subtree constructing while the finger is already moving); keeping it resident and
          parked off-screen means the drag only ever moves an element that already exists. */}
      {isActive && hasPathToShow && (
        <ShortPathDrawer
          hub={shortHub.hub}
          isLoading={shortHub.isLoading}
          isError={shortHub.isError}
          onRetry={shortHub.retry}
          open={pathDrawer}
          dragging={dragging}
          x={drawerX}
          onClose={() => setPathDrawer(false)}
        />
      )}
    </section>
  );
}

export default ShortCard;
