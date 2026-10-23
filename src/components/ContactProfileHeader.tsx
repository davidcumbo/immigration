import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import './contactProfile.css';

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

/**
 * Slides a row whose children snap to its centre (`scroll-snap-align: center` — the profile's row
 * of circles, from the eighth) until `child` is whole: to the nearest rest position, a child
 * centred, that shows it, since the row rests nowhere else and a spot between two would leave the
 * browser to choose. Sideways only, never the page (scrollIntoView would move that too). A row
 * that does not slide, or a child that is not drawn, is left alone.
 */
export function revealSnapped(row: HTMLElement, child: HTMLElement): void {
  if (row.scrollWidth <= row.clientWidth) return;
  const box = row.getBoundingClientRect();
  const target = child.getBoundingClientRect();
  if (target.width === 0) return;
  const beyondEnd = target.right - box.right;
  const beyondStart = box.left - target.left;
  if (beyondEnd <= 0 && beyondStart <= 0) return;
  // Each drawn child's rest position, as the scroll that would centre it.
  const rests = [...row.children]
    .map((node) => node.getBoundingClientRect())
    .filter((rect) => rect.width > 0)
    .map((rect) => rect.left + rect.width / 2 - (box.left + box.width / 2));
  const showing = beyondEnd > 0 ? rests.filter((rest) => rest >= beyondEnd) : rests.filter((rest) => rest <= -beyondStart);
  if (!showing.length) return;
  row.scrollLeft += beyondEnd > 0 ? Math.min(...showing) : Math.max(...showing);
}

interface ContactProfileHeaderProps {
  name: string;
  avatar?: string | null;
  backgroundImage?: string | null;
  verified?: boolean;
  /** What a screen reader says for the seal ("Verificado"). */
  verifiedLabel?: string;
  subtitle?: React.ReactNode;
  toolbarContent?: React.ReactNode;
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
export function ContactProfileHeader({ name, avatar, backgroundImage, verified, verifiedLabel, subtitle, toolbarContent, actions, actionsLabel, children, options, optionsLabel, backLabel, onBack }: ContactProfileHeaderProps) {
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

  // The iOS contact card scrolled (the owner's reference, 2026-10-09): once the big name has gone
  // under the toolbar, the toolbar shows the name between its side buttons. "Under the toolbar"
  // is measured where the toolbar stops — its sticky `top` plus its height — so the swap happens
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
          <img src={visiblePoster} alt="" referrerPolicy="no-referrer" fetchPriority="high" onError={() => setFailedPoster(visiblePoster)} />
        </div>
      )}
      {/* `ui-liquid` on every glass surface below: the platform's one liquid material
          (surface.css); contactProfile.css states only the shapes. */}
      <div ref={toolbar} className="contact-profile-toolbar" data-condensed={condensed ? 'true' : undefined}>
        <button type="button" className="contact-profile-control ui-liquid" onClick={onBack} aria-label={backLabel}>
          <ArrowLeft size={20} />
        </button>
        {toolbarContent && <div className="contact-profile-toolbar-content">{toolbarContent}</div>}
        {/* The name the toolbar shows once the big one has scrolled under it. A copy: the h1
            below stays the page's heading, so this one is hidden from screen readers. */}
        <div className="contact-profile-toolbar-title" aria-hidden="true">{name}</div>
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
          {open && options && (
            <div id={optionsId} className="contact-profile-options-panel ui-liquid" onClick={(event) => {
              if ((event.target as Element).closest('button, a')) setOpen(false);
            }}>
              {options}
            </div>
          )}
        </div>
      </div>
      <div className="contact-profile-identity">
        <div className="contact-profile-avatar ui-liquid">
          <Avatar key={avatar} src={avatar} alt={name} className="h-full w-full rounded-full object-cover" />
          {verified && <span className="contact-profile-verified"><VerifiedBadge ring label={verifiedLabel} /></span>}
        </div>
        <h1 ref={title}>{name}</h1>
        {subtitle && <div className="contact-profile-subtitle">{subtitle}</div>}
      </div>
      {actionsLabel
        ? <ContactProfileTabs label={actionsLabel} className="contact-profile-tabs--actions">{actions}</ContactProfileTabs>
        : <div className="contact-profile-actions">{actions}</div>}
      <div className="contact-profile-details">{children}</div>
    </section>
  );
}

/**
 * The profile's tab row, on both profiles: round glass tabs on one line that stick just under the
 * toolbar while the page scrolls (the owner, 2026-10-09: "os botões círculos da aba param assim
 * no topo com o nome e os botões laterais"). Only while it is stuck does a frosted band sit behind
 * it — iOS 26's scroll edge — so what scrolls underneath never fights the symbols; and the page is
 * told (`data-tabs-stuck`), so the toolbar's band joins it without a seam.
 *
 * Stuck is read from a 1px mark just above the row: the row sticks once its natural top (the
 * mark's, plus the row's own top margin) reaches its sticky `top`.
 */
export function ContactProfileTabs({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  const nav = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const row = nav.current;
    const sentinel = mark.current;
    if (!row || !sentinel || typeof IntersectionObserver === 'undefined') return;
    let observer: IntersectionObserver | null = null;
    const watch = () => {
      observer?.disconnect();
      const style = getComputedStyle(row);
      const line = Math.max(0, Math.round((parseFloat(style.top) || 0) - (parseFloat(style.marginTop) || 0)));
      observer = new IntersectionObserver(([entry]) => {
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < line);
      }, { rootMargin: watchedFrom(line) });
      observer.observe(sentinel);
    };
    watch();
    window.addEventListener('resize', watch, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', watch);
    };
  }, []);

  useLayoutEffect(() => {
    const page = nav.current?.closest<HTMLElement>('.contact-profile-page');
    if (!page) return;
    if (stuck) page.dataset.tabsStuck = 'true';
    else delete page.dataset.tabsStuck;
    return () => { delete page.dataset.tabsStuck; };
  }, [stuck]);

  // A listed specialist's row slides sideways (contactProfile.css, from the eighth circle), and
  // the open tab is never left outside its first screen: the owner's default, Jornada, is the
  // sixth circle, a deep link's Serviços the eighth. Whenever circles join the row or the open
  // one changes, the row slides until that circle is whole — the row alone, never the page. A
  // circle the person tapped is already on screen, so a tap moves nothing.
  useLayoutEffect(() => {
    const strip = row.current;
    if (!strip || typeof MutationObserver === 'undefined') return;
    const reveal = () => {
      const current = strip.querySelector<HTMLElement>('[aria-current="page"]');
      if (current) revealSnapped(strip, current);
    };
    reveal();
    const changes = new MutationObserver(reveal);
    changes.observe(strip, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
    return () => changes.disconnect();
  }, []);

  return (
    <>
      <div ref={mark} className="contact-profile-tabs-mark" aria-hidden="true" />
      <nav ref={nav} aria-label={label} className={className ? `contact-profile-tabs ${className}` : 'contact-profile-tabs'} data-stuck={stuck ? 'true' : undefined}>
        <div ref={row}>{children}</div>
      </nav>
    </>
  );
}

/**
 * One of the profile's round action buttons — the owner's reference (2026-10-09) is the iOS 26
 * contact card: a circle of liquid glass with the symbol alone. The name is still there for
 * whoever cannot see the symbol: it is the button's accessible name, and its tooltip.
 * AccompanyButton draws the same circle (`appearance="contact"`).
 */
export function ContactProfileAction({ icon, label, onClick, disabled = false }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="contact-profile-action ui-liquid" onClick={onClick} disabled={disabled} title={label}>
      <span className="contact-profile-action-icon" aria-hidden="true">{icon}</span>
      <span className="contact-profile-action-label">{label}</span>
    </button>
  );
}
