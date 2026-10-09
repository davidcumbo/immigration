import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import './contactProfile.css';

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
  children: React.ReactNode;
  options?: React.ReactNode;
  optionsLabel: string;
  backLabel: string;
  onBack: () => void;
}

/** Presentation only: callers retain permissions and existing action handlers. */
export function ContactProfileHeader({ name, avatar, backgroundImage, verified, verifiedLabel, subtitle, toolbarContent, actions, children, options, optionsLabel, backLabel, onBack }: ContactProfileHeaderProps) {
  const [open, setOpen] = useState(false);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const visiblePoster = backgroundImage && failedPoster !== backgroundImage ? backgroundImage : null;
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const poster = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const optionsId = useId();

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
      <div className="contact-profile-toolbar">
        <button type="button" className="contact-profile-control ui-liquid" onClick={onBack} aria-label={backLabel}>
          <ArrowLeft size={20} />
        </button>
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
        <h1>{name}</h1>
        {subtitle && <div className="contact-profile-subtitle">{subtitle}</div>}
      </div>
      <div className="contact-profile-actions">{actions}</div>
      <div className="contact-profile-details">{children}</div>
    </section>
  );
}

/**
 * One of the profile's round action buttons — the owner's reference (2026-10-09) is the iOS 26
 * contact card: a circle of liquid glass with the symbol alone. The name is still there for
 * whoever cannot see the symbol: it is the button's accessible name, and its tooltip.
 * AccompanyButton and FollowBusinessButton draw the same circle (`appearance="contact"`).
 */
export function ContactProfileAction({ icon, label, onClick, disabled = false }: { icon: React.ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="contact-profile-action ui-liquid" onClick={onClick} disabled={disabled} title={label}>
      <span className="contact-profile-action-icon" aria-hidden="true">{icon}</span>
      <span className="contact-profile-action-label">{label}</span>
    </button>
  );
}
