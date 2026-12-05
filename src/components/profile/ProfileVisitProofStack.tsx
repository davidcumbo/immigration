import React, { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { formatCount } from '../../lib/formatCount';
import { flagEmoji } from '../../lib/countryGuide';
import { CountryFlag } from '../ui/CountryFlag';

const FLAG_PX = 22;
const GAP_PX = 4;
const PLUS_PX = 22;
const COUNT_PX = 16;

const ISO2 = /^[A-Za-z]{2}$/;

/** Sorted unique ISO2 codes from the Visitas `country_key` (comma-separated). */
export function visitCountryCodesFromKey(countryKey: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of countryKey.split(',')) {
    const code = part.trim().toUpperCase();
    if (!ISO2.test(code) || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

/**
 * Tiny vertical stack of visited-country flags — under Back, top → down.
 * Stops before the profile action/tab row; leftover countries open via "+".
 * The Visitas number appears only after the "+" (the acréscimo).
 */
export function ProfileVisitProofStack({
  countryCodes,
  visitCount,
  onOpenVisits,
  className,
}: {
  countryCodes: string[];
  visitCount: number;
  onOpenVisits?: () => void;
  className?: string;
}) {
  const { t, language } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [fitCount, setFitCount] = useState(countryCodes.length);

  const codes = countryCodes
    .map((c) => c.trim().toUpperCase())
    .filter((c, i, all) => ISO2.test(c) && all.indexOf(c) === i);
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
        setFitCount(codes.length);
        return;
      }
      const rootTop = root.getBoundingClientRect().top;
      const stopTop = stop.getBoundingClientRect().top;
      const room = Math.max(0, stopTop - rootTop - 8);
      const withoutPlus = Math.floor(room / (FLAG_PX + GAP_PX));
      if (codes.length <= Math.max(0, withoutPlus)) {
        setFitCount(codes.length);
        return;
      }
      const forControls = PLUS_PX + GAP_PX + COUNT_PX + GAP_PX;
      const withPlusAndCount = Math.floor((room - forControls) / (FLAG_PX + GAP_PX));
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
  }, [codes.length, expanded]);

  if (codes.length === 0 && visitCount <= 0) return null;

  if (codes.length === 0) {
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

  const visible = expanded ? codes : codes.slice(0, fitCount);
  const hidden = Math.max(0, codes.length - fitCount);
  const showPlus = !expanded && hidden > 0;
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
      {visible.map((code) => (
        <Link
          key={code}
          to={`/countries/${encodeURIComponent(code)}`}
          className="contact-profile-visit-proof-face"
          title={code}
          aria-label={code}
        >
          <CountryFlag code={code} emoji={flagEmoji(code)} size="avatarXs" />
        </Link>
      ))}
      {showPlus && (
        <button
          type="button"
          className="contact-profile-visit-proof-more"
          aria-expanded={false}
          aria-label={t('visitsProofExpand') || 'Ver mais países'}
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
