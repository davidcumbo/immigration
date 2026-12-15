import React, { useId, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { AccompanyButton } from './AccompanyButton';
import { useLanguage } from '../lib/LanguageContext';
import { recommendationProofText, recommendationReasonText } from '../lib/recommendations/reasons';
import { markPeopleSuggestionsSeen, type SuggestedPerson } from '../lib/peopleSuggestions';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';
import { mediaSrc } from '../lib/platform';
import { FEED_SUGGESTION_INSET_X } from '../lib/feedSideInset';

interface SuggestionsProps {
  people: SuggestedPerson[];
  onDismiss: (id: string) => void;
  dismissingId?: string;
  priority?: boolean;
}

/** Same tucked accent band as Acompanhar — label/action only (specialists → Agendar). */
export type SuggestionPrimaryAction = {
  label: string;
  onClick: () => void;
  ariaLabel?: string;
};

export function SuggestedPersonCard({ person, onDismiss, dismissingId, compact = false, borderless = false, feedStyle = 'mini', surface = compact ? 'people' : 'home_feed', active = true, priority = false, primaryAction }: {
  person: SuggestedPerson; compact?: boolean; borderless?: boolean; feedStyle?: 'mini' | 'card'; surface?: string; active?: boolean;
  primaryAction?: SuggestionPrimaryAction;
} & Omit<SuggestionsProps, 'people'>) {
  const { t } = useLanguage();
  // Optional `reasonLabel` / `proofLabel` let specialist rails reuse this card —
  // Home must not invent a second card chrome.
  const reason = person.reasonLabel
    || recommendationReasonText(person.reason, t)
    || t('peopleSuggestionsTitle');
  const proofLabel = person.proofLabel
    || (person.reasonLabel
      ? null
      : recommendationProofText(person.reason, person.proofCount ?? 0, t));
  const proofAvatars = person.proofAvatars ?? [];
  const showProof = Boolean(proofLabel && proofAvatars.length > 0);
  const dismissing = dismissingId === person.id;
  const cardRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const card = cardRef.current;
    if (!active || !card || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      recordImpressions('profile', [person.id], surface);
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(card);
    return () => observer.disconnect();
  }, [person.id, surface, active]);

  // Shorts glass tiles keep Acompanhar with the feed tile's tucked accent band.
  // Home / Search feed tiles are mini: avatar + name only (owner 2026-12-04).
  const railShell = borderless
    ? 'suggestion-card suggestion-card--rail suggestion-card--on-glass relative flex h-[318px] w-[212px] shrink-0 snap-start flex-col items-center overflow-hidden border-0 bg-transparent p-0 shadow-none outline-none ring-0'
    : feedStyle === 'mini'
      ? 'suggestion-card suggestion-card--rail suggestion-card--feed suggestion-card--mini relative flex w-[88px] shrink-0 snap-start flex-col items-center overflow-hidden border-0 bg-transparent p-0 text-left shadow-none outline-none ring-0'
      : 'suggestion-card suggestion-card--rail suggestion-card--feed relative flex h-[318px] w-[212px] shrink-0 snap-start flex-col items-stretch overflow-hidden border-0 bg-transparent p-0 text-foreground shadow-none outline-none ring-0';

  if (compact) {
    return (
      <li ref={cardRef} className="suggestion-card suggestion-card--row flex min-w-0 flex-col gap-2 py-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link to={`/profile/${encodeURIComponent(person.id)}`} onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)} className="shrink-0">
            <Avatar priority={priority} src={person.avatarUrl} alt={person.name} userId={person.id} className="h-12 w-12 rounded-full sm:h-16 sm:w-16" />
          </Link>
          <Link to={`/profile/${encodeURIComponent(person.id)}`} onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)} className="min-w-0 flex-1">
            <p className="text-[length:calc(clamp(0.75rem,3.3vw,0.875rem)*var(--a11y-text,1))] font-bold leading-tight text-foreground sm:text-base" title={person.name}>{person.name}</p>
            <p className="mt-1 text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-snug text-muted-foreground sm:text-xs">{reason}</p>
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AccompanyButton userId={person.id} userName={person.name} surface={surface} size="sm"
            className="suggestion-card-action [&>button]:border-accent [&>button]:bg-accent [&>button]:text-black [&>button]:font-bold [&>button:hover]:bg-accent-hover min-w-0 flex-1 sm:flex-none [&>button]:min-h-10 [&>button]:w-full [&>button]:rounded-lg [&>button]:gap-1 [&>button]:px-2 [&>button]:text-[length:calc(clamp(0.625rem,2.6vw,0.6875rem)*var(--a11y-text,1))] sm:[&>button]:px-3 sm:[&>button]:fs-11 [&>button]:min-w-0 [&>button]:max-w-full [&>button]:whitespace-nowrap [&>button]:leading-tight [&>button]:tracking-normal [&>button>span]:min-w-0 [&>button>span]:truncate" />
          <button type="button" onClick={() => onDismiss(person.id)} disabled={Boolean(dismissingId)}
            aria-label={`${t('peopleDismiss')}: ${person.name}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-50">
            {dismissing ? <Loader2 size={18} className="animate-spin" /> : <X size={18} />}
          </button>
        </div>
      </li>
    );
  }

  const nameTone = borderless ? 'text-white' : 'text-foreground';
  const reasonTone = borderless ? 'text-white/75' : 'text-muted-foreground';
  const avatarTone = borderless ? 'bg-white/15' : 'bg-background/40';
  const dismissTone = borderless
    ? 'text-white/75 hover:bg-white/15 hover:text-white'
    : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground';

  // Search keeps the mini rail; Home can opt back into the full card.
  if (!borderless && feedStyle === 'mini') {
    return (
      <li ref={cardRef} className={railShell}>
        <Link
          to={`/profile/${encodeURIComponent(person.id)}`}
          onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)}
          className="suggestion-card-face flex w-full flex-col items-center gap-1.5"
        >
          <span className="suggestion-avatar flex shrink-0 justify-center">
            <Avatar
              priority={priority}
              src={person.avatarUrl}
              alt={person.name}
              userId={person.id}
              iconClassName="h-1/2 w-1/2 text-muted-foreground"
              className={`suggestion-avatar-face h-14 w-14 rounded-full sm:h-16 sm:w-16 ${avatarTone}`}
            />
          </span>
          <p className={`suggestion-name w-full text-center text-[length:calc(0.6875rem*var(--a11y-text,1))] font-bold leading-tight ${nameTone}`}>
            {person.name}
          </p>
        </Link>
      </li>
    );
  }

  const body = (
    <>
      <button type="button" onClick={() => onDismiss(person.id)} disabled={Boolean(dismissingId)}
        aria-label={`${t('peopleDismiss')}: ${person.name}`}
        className={`absolute right-1.5 top-1.5 z-[2] flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-50 ${dismissTone}`}>
        {dismissing ? <Loader2 size={16} className="animate-spin" /> : <X size={16} strokeWidth={2} />}
      </button>

      <Link
        to={`/profile/${encodeURIComponent(person.id)}`}
        onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)}
        className="suggestion-avatar mt-4 mb-2 flex shrink-0 justify-center"
      >
        <Avatar
          priority={priority}
          src={person.avatarUrl}
          alt={person.name}
          userId={person.id}
          iconClassName="h-1/2 w-1/2 text-white/65"
          className={`suggestion-avatar-face h-[160px] w-[160px] rounded-full ${avatarTone}`}
        />
      </Link>

      <Link
        to={`/profile/${encodeURIComponent(person.id)}`}
        onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)}
        className="mb-1 w-full min-w-0 shrink-0 px-0.5 text-center"
      >
        <p className={`suggestion-name text-[length:calc(clamp(0.75rem,2.8vw,0.8125rem)*var(--a11y-text,1))] font-bold leading-5 ${nameTone}`}>
          {person.name}
        </p>
        {showProof ? (
          <span className={`suggestion-proof mt-1 flex min-w-0 items-start justify-center gap-1.5 ${reasonTone}`}>
            <span className="mt-0.5 flex shrink-0 items-center" aria-hidden="true">
              {proofAvatars.map((src, index) => (
                <img
                  key={`${src}-${index}`}
                  src={mediaSrc(src)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className={`h-4 w-4 rounded-full object-cover ring-1 ring-black/40 ${index > 0 ? '-ml-1.5' : ''}`}
                />
              ))}
            </span>
            <span className="suggestion-reason suggestion-proof-label min-w-0 text-[length:calc(clamp(0.625rem,2.3vw,0.6875rem)*var(--a11y-text,1))] leading-4">
              {proofLabel}
            </span>
          </span>
        ) : (
          <p className={`suggestion-reason mt-1 text-[length:calc(clamp(0.625rem,2.3vw,0.6875rem)*var(--a11y-text,1))] leading-4 ${reasonTone}`}>
            {reason}
          </p>
        )}
      </Link>
    </>
  );

  // Same Acompanhar as the feed suggestion tile: face above, accent band tucked under
  // the face curve (suggestion-card-action--comment), not a flat pill floating in the card.
  // Specialists keep this chrome and only swap the label/action via `primaryAction`.
  const faceShell = borderless
    ? 'suggestion-card-face relative z-[1] flex min-h-0 w-full flex-1 flex-col items-center px-2.5 pb-3 pt-2.5'
    : 'suggestion-card-face relative z-[1] flex min-h-0 w-full flex-1 flex-col items-center overflow-hidden rounded-[var(--ui-radius)] bg-surface-2 p-3';
  const actionShell =
    'suggestion-card-action suggestion-card-action--comment !block w-full min-w-0 [&>button]:border-0 [&>button]:bg-accent [&>button]:font-bold [&>button]:tracking-normal [&>button]:text-black [&>button:hover]:bg-accent-hover [&>button>svg]:hidden';

  return (
    <li ref={cardRef} className={railShell}>
      <div className={faceShell}>
        {body}
      </div>
      <div className="suggestion-card-action-slot relative z-0 w-full shrink-0">
        {/* Same tucked accent band as community Aderir: block shell, not inline-block pill. */}
        {primaryAction ? (
          <div className={actionShell}>
            <button
              type="button"
              onClick={primaryAction.onClick}
              aria-label={primaryAction.ariaLabel || primaryAction.label}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-sm border-0 bg-accent px-3 py-1.5 fs-11 font-bold tracking-normal text-black hover:bg-accent-hover"
            >
              <span>{primaryAction.label}</span>
            </button>
          </div>
        ) : (
          <AccompanyButton userId={person.id} userName={person.name} surface={surface} size="sm"
            className={actionShell} />
        )}
      </div>
    </li>
  );
}

export function PeopleSuggestions({ people, onDismiss, dismissingId, viewerId, priority = false, feedStyle = 'mini' }: SuggestionsProps & { viewerId?: string; feedStyle?: 'mini' | 'card' }) {
  const { t } = useLanguage();
  const titleId = useId();
  const railRef = useRef<HTMLElement>(null);
  const hasPeople = people.length > 0;
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !viewerId || !hasPeople || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      markPeopleSuggestionsSeen(viewerId);
      markSuggestionRailShown(viewerId, 'people');
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(rail);
    return () => observer.disconnect();
    // hasPeople (not people.length) — growing the rail must not remount mark-seen.
  }, [viewerId, hasPeople]);
  if (!people.length) return null;
  return (
    <section ref={railRef} aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className={`mb-2 flex items-center justify-between gap-3 ${FEED_SUGGESTION_INSET_X}`}>
        <h2 id={titleId} className="text-base font-bold">{t('peopleSuggestionsTitle')}</h2>
        <Link to="/people" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">{t('seeAll')}</Link>
      </div>
      {/* Same lateral inset as Notifications page chrome (`mx-4` / FEED_SUGGESTION_INSET). */}
      <ul
        className={`suggestion-rail flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain ${FEED_SUGGESTION_INSET_X} pb-1 sm:gap-3`}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {people.map((person, index) => <SuggestedPersonCard key={person.id} person={person} priority={priority && index < 3} feedStyle={feedStyle} onDismiss={onDismiss} dismissingId={dismissingId} />)}
      </ul>
    </section>
  );
}
