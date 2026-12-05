import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { formatCount } from '../../lib/formatCount';
import type { ProfileVisitProofFace } from '../../lib/profileVisitProof';

const FACE_PX = 22;
const GAP_PX = 4;
const PLUS_PX = 22;
const COUNT_PX = 16;

/**
 * Tiny vertical stack of Visitas social-proof faces — under Back, top → down.
 * Stops before the profile action/tab row; leftover faces open via "+".
 * The Visitas number appears only after the "+" (the acréscimo), not under every stack.
 */
export function ProfileVisitProofStack({
  faces,
  visitCount,
  onOpenVisits,
  className,
}: {
  faces: ProfileVisitProofFace[];
  visitCount: number;
  onOpenVisits?: () => void;
  className?: string;
}) {
  const { t, language } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const [fitCount, setFitCount] = useState(faces.length);

  const usable = faces.filter((face) => !failed.has(face.avatarUrl));
  const countLabel = formatCount(Math.max(0, visitCount), language);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const measure = () => {
      const header = root.closest('.contact-profile-header');
      const stop = header?.querySelector<HTMLElement>(
        '.contact-profile-tabs--actions, .contact-profile-actions',
      );
      if (!stop) {
        setFitCount(usable.length);
        return;
      }
      const rootTop = root.getBoundingClientRect().top;
      const stopTop = stop.getBoundingClientRect().top;
      const room = Math.max(0, stopTop - rootTop - 8);
      // If everything fits with no "+", no count is drawn under the stack.
      const withoutPlus = Math.floor(room / (FACE_PX + GAP_PX));
      if (usable.length <= Math.max(0, withoutPlus)) {
        setFitCount(usable.length);
        return;
      }
      // Truncated: faces + "+" + count (acréscimo).
      const forControls = PLUS_PX + GAP_PX + COUNT_PX + GAP_PX;
      const withPlusAndCount = Math.floor((room - forControls) / (FACE_PX + GAP_PX));
      setFitCount(Math.max(0, withPlusAndCount));
    };

    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(document.documentElement);
    const header = root.closest('.contact-profile-header');
    if (header) resize.observe(header);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      resize.disconnect();
      window.removeEventListener('scroll', measure);
    };
  }, [usable.length, expanded]);

  if (usable.length === 0 && visitCount <= 0) return null;

  // No proof faces — only the number under Back (opens Visitas).
  if (usable.length === 0) {
    return (
      <div ref={rootRef} className={cn('contact-profile-visit-proof', className)}>
        <button
          type="button"
          className="contact-profile-visit-proof-count"
          onClick={onOpenVisits}
          aria-label={`${countLabel} ${t('visits') || 'Visitas'}`}
        >
          {countLabel}
        </button>
      </div>
    );
  }

  const visible = expanded ? usable : usable.slice(0, fitCount);
  const hidden = Math.max(0, usable.length - fitCount);
  const showPlus = !expanded && hidden > 0;
  // Count only after "+" (or after "−" once expanded from that state).
  const showCount = visitCount > 0 && (showPlus || expanded);

  return (
    <div
      ref={rootRef}
      className={cn(
        'contact-profile-visit-proof',
        expanded && 'contact-profile-visit-proof--expanded',
        className,
      )}
    >
      {visible.map((face) => (
        <Link
          key={`${face.countryCode}:${face.userId}`}
          to={`/profile/${encodeURIComponent(face.userId)}`}
          className="contact-profile-visit-proof-face"
          title={face.countryCode}
        >
          <img
            src={mediaSrc(face.avatarUrl)}
            alt=""
            width={FACE_PX}
            height={FACE_PX}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              setFailed((prev) => {
                const next = new Set(prev);
                next.add(face.avatarUrl);
                return next;
              });
            }}
          />
        </Link>
      ))}
      {showPlus && (
        <button
          type="button"
          className="contact-profile-visit-proof-more"
          aria-expanded={false}
          aria-label={t('visitsProofExpand') || 'Ver mais visitantes'}
          title={t('visitsProofExpand') || 'Ver mais'}
          onClick={() => setExpanded(true)}
        >
          <Plus size={14} strokeWidth={2.75} aria-hidden />
          <span className="sr-only">+{hidden}</span>
        </button>
      )}
      {expanded && (
        <button
          type="button"
          className="contact-profile-visit-proof-more contact-profile-visit-proof-more--collapse"
          aria-expanded={true}
          aria-label={t('visitsProofCollapse') || 'Mostrar menos'}
          onClick={() => setExpanded(false)}
        >
          −
        </button>
      )}
      {showCount && (
        <button
          type="button"
          className="contact-profile-visit-proof-count"
          onClick={onOpenVisits}
          aria-label={`${countLabel} ${t('visits') || 'Visitas'}`}
        >
          {countLabel}
        </button>
      )}
    </div>
  );
}
