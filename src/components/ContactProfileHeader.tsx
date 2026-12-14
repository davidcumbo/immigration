import React, { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { rowDockProgress, rowDockedScale, rowScaleAt } from '../lib/profileRowDock';
import { stuckScrollTop } from '../lib/stickyHold';
import { useStoryRingState } from '../lib/ActiveStoryAuthorsContext';
import {
  getStorySeenEpoch,
  ringStateForStoryIds,
  seenStoryIds,
  subscribeStorySeen,
} from '../lib/storySeen';
import { cn } from '../lib/utils';
import './contactProfile.css';
import { mediaSrc } from '../lib/platform';
import { avatarTransitionName } from '../lib/viewTransition';

/**
 * The area the header's observers watch: from `line` (px from the top of the screen) down to far
 * below it. So "not intersecting" can only mean ABOVE the line — a jump that carries an element
 * from below the screen straight past the line (a restored scroll position, a fast fling) still
 * changes its state, and the observer still reports it. With the screen alone as the root, below
 * and above were both "not intersecting", and such a jump went unreported.
 */
function watchedFrom(line: number): string {
  return `-${line}px 0px 100000px 0px`;
}

interface ContactProfileHeaderProps {
  name: string;
  /** Member id — live-story ring on the profile photo. */
  userId?: string | null;
  avatar?: string | null;
  /**
   * Live story ids for this profile (from `/api/profile/stories`). When set, the ring
   * uses this complete set — colourful until every id was opened on this device; absent
   * when the list is empty (no ring). Falls back to the shared active-authors map.
   */
  liveStoryIds?: readonly string[];
  /**
   * Optional strip above the avatar (the member's live story sequence).
   * Rendered only when the caller passes content — no empty reserved height.
   */
  aboveAvatar?: React.ReactNode;
  backgroundImage?: string | null;
  /**
   * The seal on the avatar: blue for a verified profile, grey for a specialist not yet verified;
   * none for a member. `label` is what a screen reader says ("Verificado", "Ainda não verificado").
   */
  seal?: { verified: boolean; label: string };
  subtitle?: React.ReactNode;
  toolbarContent?: React.ReactNode;
  /**
   * One round control drawn right under the "…" button, the same size (the owner, 2026-10-24: a
   * visitor's "Mensagem"). Give it the `contact-profile-control ui-liquid` button.
   */
  sideAction?: React.ReactNode;
  /**
   * Tiny vertical strip immediately under the Back control (Visitas social-proof faces).
   */
  optionsAside?: React.ReactNode;
  /**
   * The avatar IS the Acompanhar button (the owner, 2026-10-24) for a signed-in visitor: a tap
   * accompanies — a gear turns once round the ring, which then stays a plain glass ring in HIMMIH blue,
   * and a check is drawn in the middle with "Obrigado por acompanhar-me!" and fades — and the next
   * tap stops.
   */
  accompany?: AvatarAccompany;
  /** The open tab: changing it while the row is docked keeps the row docked (ContactProfileTabs). */
  openTab?: string;
  actions: React.ReactNode;
  /**
   * When the action row also carries the page's tabs (the user profile, the owner 2026-10-10:
   * "ponha os botões de publicação, repost, sobre e jornada na fila de círculos"), its name for
   * screen readers: the row is then the sticky ContactProfileTabs, stopping under the name.
   */
  actionsLabel?: string;
  children: React.ReactNode;
  options?: React.ReactNode;
  optionsLabel: string;
  backLabel: string;
  onBack: () => void;
}

/** Presentation only: callers retain permissions and existing action handlers. */
export function ContactProfileHeader({ name, userId, avatar, liveStoryIds, aboveAvatar, backgroundImage, seal, subtitle, toolbarContent, sideAction, optionsAside, accompany, openTab, actions, actionsLabel, children, options, optionsLabel, backLabel, onBack }: ContactProfileHeaderProps) {
  const [open, setOpen] = useState(false);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const visiblePoster = backgroundImage && failedPoster !== backgroundImage ? backgroundImage : null;
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const poster = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [condensed, setCondensed] = useState(false);
  const optionsId = useId();

  // Condensed: the big name has gone under the toolbar. The name scrolls away with the page and is
  // not repeated (the owner, 2026-10-24); the toolbar's counts and the visitor's "Mensagem" leave
  // its line for the row of circles docking there, and its glass band appears. "Under the toolbar"
  // is measured where the toolbar stops — its sticky `top` plus its height — so the change happens
  // exactly as the name disappears behind it, at every width.
  useEffect(() => {
    const bar = toolbar.current;
    const heading = title.current;
    if (!bar || !heading || typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver | null = null;
    const watch = () => {
      observer?.disconnect();
      const line = Math.max(0, Math.round((parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight));
      observer = new IntersectionObserver(([entry]) => {
        setCondensed(!entry.isIntersecting && entry.boundingClientRect.top < line);
      }, { rootMargin: watchedFrom(line) });
      observer.observe(heading);
    };
    watch();
    window.addEventListener('resize', watch, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', watch);
    };
  }, []);

  // Over a cartaz the whole profile is dark liquid glass in either theme — its words are white on
  // a photo, and daylight glass under them would erase them. The page is the region to mark,
  // because the tabs and content cards are its children, not this header's. With no cartaz the
  // page follows the theme. `data-liquid` is read by surface.css's token scopes.
  useLayoutEffect(() => {
    const page = header.current?.closest<HTMLElement>('.contact-profile-page');
    if (!page) return;
    if (visiblePoster) page.dataset.liquid = 'dark';
    else delete page.dataset.liquid;
    return () => { delete page.dataset.liquid; };
  }, [visiblePoster]);

  useLayoutEffect(() => {
    const element = poster.current;
    const main = element?.closest('main');
    if (!visiblePoster || !element || !main) return;

    const alignPoster = () => {
      const bounds = main.getBoundingClientRect();
      element.style.setProperty('--contact-poster-left', `${bounds.left}px`);
      element.style.setProperty('--contact-poster-width', `${bounds.width}px`);
    };

    alignPoster();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(alignPoster);
    observer?.observe(main);
    window.addEventListener('resize', alignPoster, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', alignPoster);
    };
  }, [visiblePoster]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <section ref={header} className={visiblePoster ? 'contact-profile-header contact-profile-header--poster' : 'contact-profile-header'}>
      {visiblePoster && (
        <div ref={poster} className="contact-profile-poster" aria-hidden="true">
          <img src={mediaSrc(visiblePoster)} alt="" referrerPolicy="no-referrer" fetchPriority="high" onError={() => setFailedPoster(visiblePoster)} />
        </div>
      )}
      {/* `ui-liquid` on every glass surface below: the platform's one liquid material
          (surface.css); contactProfile.css states only the shapes. */}
      {/* While its menu is open the toolbar rises over the row of circles (`data-menu-open`), which
          otherwise sits over the toolbar's glass once docked on its line. */}
      <div ref={toolbar} className="contact-profile-toolbar" data-condensed={condensed ? 'true' : undefined} data-menu-open={open ? 'true' : undefined}>
        <div className="contact-profile-toolbar-start">
          <button type="button" className="contact-profile-control ui-liquid" onClick={onBack} aria-label={backLabel}>
            <ArrowLeft size={20} />
          </button>
          {optionsAside}
        </div>
        {toolbarContent && <div className="contact-profile-toolbar-content">{toolbarContent}</div>}
        <div ref={container} className="contact-profile-options" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}>
          {options ? (
            <button ref={trigger} type="button" className="contact-profile-control ui-liquid" aria-label={optionsLabel} aria-expanded={open} aria-controls={optionsId} onClick={() => setOpen(!open)}>
              <MoreHorizontal size={22} />
            </button>
          ) : (
            <span className="contact-profile-control-spacer" aria-hidden="true" />
          )}
          {/* Before the panel, so the open menu is drawn over it. */}
          {sideAction && <div className="contact-profile-side-action">{sideAction}</div>}
          {open && options && (
            <div id={optionsId} className="contact-profile-options-panel ui-liquid ui-liquid--float" onClick={(event) => {
              if ((event.target as Element).closest('button, a')) setOpen(false);
            }}>
              {options}
            </div>
          )}
        </div>
      </div>
      <div className="contact-profile-identity">
        {aboveAvatar}
        <ProfileAvatar name={name} userId={userId} avatar={avatar} liveStoryIds={liveStoryIds} seal={seal} accompany={accompany} />
        <h1 ref={title}>{name}</h1>
        {subtitle && <div className="contact-profile-subtitle">{subtitle}</div>}
      </div>
      {actionsLabel
        ? <ContactProfileTabs label={actionsLabel} className="contact-profile-tabs--actions" dockOn={toolbar} openKey={openTab}>{actions}</ContactProfileTabs>
        : <div className="contact-profile-actions">{actions}</div>}
      <div className="contact-profile-details">{children}</div>
    </section>
  );
}

/**
 * The profile's row of circles. While the page scrolls it docks on the toolbar's line, between
 * Back and "…" (the owner, 2026-10-24): over the last stretch before it arrives it shrinks with the
 * scroll itself to the toolbar's control size (lib/profileRowDock.ts), and its sticky `top`
 * centres it on those controls, where it stays. The name above it scrolls away with the page.
 *
 * The approach is read from a 1px mark just above the row: the row's natural top is the mark's
 * plus the row's own top margin, and it docks when that reaches its sticky `top`. One read and
 * one write per frame, and only while the page scrolls — React is not involved.
 */
export function ContactProfileTabs({ label, children, className, dockOn, openKey }: {
  label: string;
  children: React.ReactNode;
  className?: string;
  /** The toolbar to dock on; without one the row only sticks, at its own size. */
  dockOn?: React.RefObject<HTMLElement | null>;
  /** The open tab. */
  openKey?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const openedOnce = useRef(false);

  // A tab opened while the row is docked keeps it docked (the owner, 2026-10-24: "nada pode
  // mexer"): the page goes back to where the row docked — the new tab from its start, under a row
  // that has not moved — before anything is painted. Opened from the top, nothing scrolls.
  useLayoutEffect(() => {
    if (!openedOnce.current) {
      openedOnce.current = true;
      return;
    }
    const row = nav.current;
    const sentinel = mark.current;
    if (!row || !sentinel || !dockOn) return;
    const style = getComputedStyle(row);
    const natural = sentinel.getBoundingClientRect().top + window.scrollY + (parseFloat(style.marginTop) || 0);
    const hold = stuckScrollTop(window.scrollY, natural, parseFloat(style.top) || 0);
    if (hold !== null) window.scrollTo({ top: hold, behavior: 'instant' });
  }, [openKey, dockOn]);

  useEffect(() => {
    const row = nav.current;
    const sentinel = mark.current;
    const bar = dockOn?.current;
    const strip = row?.firstElementChild;
    if (!row || !sentinel || !bar || !(strip instanceof HTMLElement)) return;
    const px = (value: string) => parseFloat(value) || 0;
    // What only a resize changes, read then: where the row docks, its top margin, and the
    // toolbar's control and inner width.
    let fixed = { line: 0, margin: 0, control: 0, toolbarWidth: 0 };
    const measure = () => {
      const rowStyle = getComputedStyle(row);
      const barStyle = getComputedStyle(bar);
      fixed = {
        line: px(rowStyle.top),
        margin: px(rowStyle.marginTop),
        control: bar.clientHeight - px(barStyle.paddingTop) - px(barStyle.paddingBottom),
        toolbarWidth: bar.clientWidth - px(barStyle.paddingLeft) - px(barStyle.paddingRight),
      };
    };
    // Per frame: the mark's position and the circles' untransformed boxes (the row's composition
    // can change — a tab opened from the menu takes a circle), then one transform. Nothing here
    // changes layout, so the reads never force one.
    let frame = 0;
    let written = '';
    const place = () => {
      frame = 0;
      const first = strip.firstElementChild;
      const last = strip.lastElementChild;
      if (!(first instanceof HTMLElement) || !(last instanceof HTMLElement)) return;
      const docked = rowDockedScale({
        circle: first.offsetHeight,
        control: fixed.control,
        rowWidth: last.offsetLeft + last.offsetWidth - first.offsetLeft,
        toolbarWidth: fixed.toolbarWidth,
      });
      const scale = rowScaleAt(rowDockProgress(sentinel.getBoundingClientRect().top + fixed.margin - fixed.line), docked);
      // At rest the row carries no transform at all.
      const transform = scale >= 1 ? '' : `scale(${scale.toFixed(4)})`;
      if (transform !== written) {
        written = transform;
        strip.style.transform = transform;
      }
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(place);
    };
    const resize = () => {
      measure();
      schedule();
    };
    measure();
    place();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', resize);
    };
  }, [dockOn]);

  return (
    <>
      <div ref={mark} className="contact-profile-tabs-mark" aria-hidden="true" />
      <nav ref={nav} aria-label={label} className={className ? `contact-profile-tabs ${className}` : 'contact-profile-tabs'}>
        <div>{children}</div>
      </nav>
    </>
  );
}

export interface AvatarAccompany {
  on: boolean;
  busy: boolean;
  /** The button's accessible name in its current state ("Acompanhar Ana", "Deixar de acompanhar Ana"). */
  label: string;
  /** "Obrigado por acompanhar-me!" */
  thanks: string;
  /** "Volte quando puder!" — the same moment when the visitor stops accompanying. */
  farewell: string;
  /** Starts or stops accompanying; reports its own failure (the page's toast). */
  onToggle: () => void;
}

/** How long the thanks stay over the photo: their fade's duration, and the timer that removes them. */
export const ACCOMPANY_THANKS_MS = 2600;

/**
 * The gear that turns round the ring as you start accompanying: 30 teeth in a 100-unit box whose middle 93.46 units are the avatar
 * (the SVG overhangs the avatar by 3.5% on each side). The teeth rise from just inside the ring's
 * edge (45.9) to 49.4; the inner circle is cut out (even-odd), so only the teeth and a thin rim
 * are drawn. Computed once — it never changes.
 */
const GEAR_PATH = (() => {
  const teeth = 30;
  const root = 46.73;
  const tip = 49.4;
  const rim = 45.9;
  const at = (radius: number, angle: number) => `${(50 + radius * Math.cos(angle)).toFixed(3)} ${(50 + radius * Math.sin(angle)).toFixed(3)}`;
  const step = (Math.PI * 2) / teeth;
  let outline = '';
  for (let tooth = 0; tooth < teeth; tooth++) {
    const start = tooth * step - Math.PI / 2;
    // Root, flank up, the tooth's top, flank down: a tooth is 40% of the pitch at its top, 62% at its foot.
    outline += `${tooth === 0 ? 'M' : 'L'}${at(root, start)}`;
    outline += `L${at(tip, start + step * 0.11)}`;
    outline += `A${tip} ${tip} 0 0 1 ${at(tip, start + step * 0.51)}`;
    outline += `L${at(root, start + step * 0.62)}`;
    outline += `A${root} ${root} 0 0 1 ${at(root, start + step)}`;
  }
  const hole = `M${50 - rim} 50A${rim} ${rim} 0 1 0 ${50 + rim} 50A${rim} ${rim} 0 1 0 ${50 - rim} 50Z`;
  return `${outline}Z${hole}`;
})();
/** The check inside the verification seal (VerifiedBadge), centred in the same 24-unit box. */
const THANKS_CHECK_PATH = 'm7.4 12.3 3.1 3.1 6.1-6.3';

/**
 * The profile photo in its ring of glass, with the seal. With `accompany`, the photo is the
 * Acompanhar button (the owner, 2026-10-24). The moment — the gear's turn, the check and "Obrigado
 * por acompanhar-me!", or "Volte quando puder!" when the next tap stops it — plays after the
 * visitor's own tap only —
 * never for someone already accompanied on arrival — and leave on a timer, so they leave too where
 * motion is reduced and nothing animates.
 */
function ProfileAvatar({ name, userId, avatar, liveStoryIds, seal, accompany }: {
  name: string;
  userId?: string | null;
  avatar?: string | null;
  liveStoryIds?: readonly string[];
  seal?: { verified: boolean; label: string };
  accompany?: AvatarAccompany;
}) {
  // The moment a tap plays — starting ("on") or stopping ("off") — counted, so a second tap
  // within it plays it afresh. It shows only while the relationship agrees with it.
  const [moment, setMoment] = useState<{ count: number; on: boolean } | null>(null);
  useEffect(() => {
    if (!moment) return;
    const timer = window.setTimeout(() => setMoment(null), ACCOMPANY_THANKS_MS);
    return () => window.clearTimeout(timer);
  }, [moment]);

  // Ring only when this account has a live story. Prefer the profile's own id list so
  // opening one story of many keeps the rim colourful until every live id is opened.
  const fromAuthors = useStoryRingState(userId);
  const seenEpoch = useSyncExternalStore(subscribeStorySeen, getStorySeenEpoch, () => 0);
  const ring = liveStoryIds
    ? ringStateForStoryIds(liveStoryIds, seenStoryIds())
    : fromAuthors;
  void seenEpoch;

  // Avatar itself skips the ring (storyRing="none"); the shell owns the rim so the large
  // profile face does not nest two rings inside the liquid glass padding.
  const face = (
    <Avatar
      key={avatar}
      src={avatar}
      alt={name}
      userId={userId}
      storyRing="none"
      className="h-full w-full rounded-full object-cover"
      transitionName={userId ? avatarTransitionName(userId) : undefined}
    />
  );
  const photo = ring === 'none' ? face : (
    <span
      className={cn(
        'avatar-story-ring relative inline-flex h-full w-full shrink-0 overflow-visible rounded-full',
        ring === 'seen' ? 'avatar-story-ring--seen' : 'avatar-story-ring--unseen',
      )}
      data-story-ring={ring}
      data-testid="profile-story-ring"
    >
      <span className="avatar-story-ring-gap">
        <span className="avatar-story-ring-face">{face}</span>
      </span>
    </span>
  );
  const sealMark = seal && <span className="contact-profile-verified"><VerifiedBadge ring unverified={!seal.verified} label={seal.label} /></span>;
  const shellClass = cn(
    'contact-profile-avatar',
    ring === 'none' ? 'ui-liquid' : 'contact-profile-avatar--live-story',
  );
  if (!accompany) return <div className={shellClass}>{photo}{sealMark}</div>;

  const toggle = () => {
    if (accompany.busy) return;
    setMoment((previous) => ({ count: (previous?.count ?? 0) + 1, on: !accompany.on }));
    accompany.onToggle();
  };
  const playing = moment !== null && moment.on === accompany.on;
  return (
    <button
      type="button"
      className={cn(shellClass, accompany.on && 'contact-profile-avatar--on')}
      aria-pressed={accompany.on}
      aria-busy={accompany.busy || undefined}
      aria-label={accompany.label}
      title={accompany.label}
      onClick={toggle}
    >
      <span className="contact-profile-avatar-tint" aria-hidden="true" />
      {photo}
      {playing && (
        <svg key={`gear-${moment.count}`} className="contact-profile-gear" viewBox="0 0 100 100" aria-hidden="true"><path d={GEAR_PATH} /></svg>
      )}
      {playing && (
        <span key={moment.count} className="contact-profile-thanks" role="status" style={{ animationDuration: `${ACCOMPANY_THANKS_MS}ms` }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={THANKS_CHECK_PATH} pathLength={1} /></svg>
          <span>{moment.on ? accompany.thanks : accompany.farewell}</span>
        </span>
      )}
      {sealMark}
    </button>
  );
}

/**
 * One of the profile's round action buttons — the owner's reference (2026-10-09) is the iOS 26
 * contact card: a circle of liquid glass with the symbol alone. The name is still there for
 * whoever cannot see the symbol: it is the button's accessible name, and its tooltip.
 */
export function ContactProfileAction({ icon, label, onClick, disabled = false }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="contact-profile-action ui-liquid" onClick={onClick} disabled={disabled} title={label}>
      <span className="contact-profile-action-icon" aria-hidden="true">{icon}</span>
      <span className="contact-profile-action-label">{label}</span>
    </button>
  );
}
