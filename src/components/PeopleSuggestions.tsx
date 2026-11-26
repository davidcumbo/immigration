import React, { useId, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { AccompanyButton } from './AccompanyButton';
import { useLanguage } from '../lib/LanguageContext';
import { recommendationReasonText } from '../lib/recommendations/reasons';
import { markPeopleSuggestionsSeen, type SuggestedPerson } from '../lib/peopleSuggestions';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';

interface SuggestionsProps {
  people: SuggestedPerson[];
  onDismiss: (id: string) => void;
  dismissingId?: string;
  priority?: boolean;
}

export function SuggestedPersonCard({ person, onDismiss, dismissingId, compact = false, borderless = false, surface = compact ? 'people' : 'home_feed', active = true, priority = false }: {
  person: SuggestedPerson; compact?: boolean; borderless?: boolean; surface?: string; active?: boolean;
} & Omit<SuggestionsProps, 'people'>) {
  const { t } = useLanguage();
  const reason = recommendationReasonText(person.reason, t) || t('peopleSuggestionsTitle');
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
  // Feed rails: ui-card surface (account theme, same as posts). Glass carousel: no chrome —
  // avatar/text/Acompanhar sit on the frost; cards slide with no side walls.
  const railShell = borderless
    ? 'suggestion-card suggestion-card--rail suggestion-card--on-glass relative flex h-[166px] w-[108px] shrink-0 snap-start flex-col items-center border-0 bg-transparent p-2 shadow-none outline-none ring-0 sm:h-[236px] sm:w-[154px] sm:p-3'
    : 'suggestion-card suggestion-card--rail ui-card ui-card--flush relative flex h-[166px] w-[108px] shrink-0 snap-start flex-col items-center p-2 sm:h-[236px] sm:w-[154px] sm:p-3';
  const nameClass = compact
    ? 'truncate text-[length:calc(clamp(0.75rem,3.3vw,0.875rem)*var(--a11y-text,1))] font-bold leading-tight text-foreground sm:text-base'
    : borderless
      ? 'truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] font-bold leading-4 text-white sm:text-sm sm:leading-5'
      : 'truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] font-bold leading-4 text-foreground sm:text-sm sm:leading-5';
  const reasonClass = compact
    ? 'mt-1 truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-tight text-muted-foreground sm:text-xs'
    : borderless
      ? 'mt-0.5 truncate text-[length:calc(clamp(0.5625rem,2.3vw,0.625rem)*var(--a11y-text,1))] leading-3 text-white/75 sm:mt-1 sm:fs-11 sm:leading-4'
      : 'mt-0.5 truncate text-[length:calc(clamp(0.5625rem,2.3vw,0.625rem)*var(--a11y-text,1))] leading-3 text-muted-foreground sm:mt-1 sm:fs-11 sm:leading-4';
  return (
    <li ref={cardRef} className={compact
      ? 'suggestion-card suggestion-card--row flex min-w-0 items-center gap-2 py-3 sm:gap-3'
      : railShell}>
      <Link to={`/profile/${encodeURIComponent(person.id)}`} onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)} className={compact ? 'shrink-0' : 'mb-1 shrink-0'}>
        <Avatar priority={priority} src={person.avatarUrl} alt={person.name} iconClassName={compact ? undefined : borderless ? 'h-1/2 w-1/2 text-white/65' : 'h-1/2 w-1/2 text-muted-foreground'} className={compact ? 'h-12 w-12 rounded-full sm:h-16 sm:w-16' : borderless ? 'h-14 w-14 rounded-full bg-white/15 sm:h-24 sm:w-24' : 'h-14 w-14 rounded-full bg-surface-2 sm:h-24 sm:w-24'} />
      </Link>
      <Link to={`/profile/${encodeURIComponent(person.id)}`} onClick={() => recordRecEvent({ type: 'recommendation_click', kind: 'profile', id: person.id }, surface)} className={compact ? 'min-w-0 flex-1' : 'mb-1 min-h-0 w-full min-w-0 flex-1 overflow-hidden text-center'}>
        <p className={nameClass} title={person.name}>{person.name}</p>
        <p className={reasonClass} title={reason}>{reason}</p>
      </Link>
      <AccompanyButton userId={person.id} userName={person.name} surface={surface} size="sm"
        className={compact
          ? 'suggestion-card-action [&>button]:border-accent [&>button]:bg-accent [&>button]:text-black [&>button]:font-bold [&>button:hover]:bg-accent-hover w-[clamp(5.5rem,25vw,7rem)] min-w-0 shrink-0 sm:w-auto [&>button]:min-h-10 [&>button]:w-full [&>button]:rounded-lg [&>button]:gap-1 [&>button]:px-1 [&>button]:text-[length:calc(clamp(0.625rem,2.6vw,0.6875rem)*var(--a11y-text,1))] [&>button>svg:not(.animate-spin)]:hidden sm:[&>button]:px-2 sm:[&>button]:fs-11 sm:[&>button>svg:not(.animate-spin)]:block [&>button]:min-w-0 [&>button]:max-w-full [&>button]:whitespace-nowrap [&>button]:leading-tight [&>button]:tracking-normal [&>button>span]:min-w-0 [&>button>span]:truncate'
          : 'suggestion-card-action [&>button]:border-accent [&>button]:bg-accent [&>button]:text-black [&>button]:font-bold [&>button:hover]:bg-accent-hover mt-auto min-w-0 w-full shrink-0 [&>button]:min-h-8 [&>button]:w-full [&>button]:gap-0.5 [&>button]:rounded-md [&>button]:px-1 [&>button]:py-1 [&>button]:text-[length:calc(clamp(0.5rem,2.2vw,0.625rem)*var(--a11y-text,1))] [&>button]:min-w-0 [&>button]:max-w-full [&>button]:whitespace-nowrap [&>button]:leading-tight [&>button]:tracking-normal [&>button>span]:min-w-0 [&>button>svg:not(.animate-spin)]:hidden sm:[&>button]:min-h-9 sm:[&>button]:text-xs'} />
      <button type="button" onClick={() => onDismiss(person.id)} disabled={Boolean(dismissingId)}
        aria-label={`${t('peopleDismiss')}: ${person.name}`}
        className={`${compact ? 'h-9 w-9 shrink-0 text-muted-foreground hover:bg-foreground/10 hover:text-foreground' : borderless ? 'absolute right-0 top-0 h-7 w-7 text-white/75 hover:bg-white/15 hover:text-white sm:right-0.5 sm:top-0.5 sm:h-8 sm:w-8' : 'absolute right-0 top-0 h-7 w-7 text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:right-0.5 sm:top-0.5 sm:h-8 sm:w-8'} flex items-center justify-center rounded-full disabled:opacity-50`}>
        {dismissing ? <Loader2 size={18} className="animate-spin" /> : <X size={18} />}
      </button>
    </li>
  );
}

export function PeopleSuggestions({ people, onDismiss, dismissingId, viewerId, priority = false }: SuggestionsProps & { viewerId?: string }) {
  const { t } = useLanguage();
  const titleId = useId();
  const railRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !viewerId || !people.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      markPeopleSuggestionsSeen(viewerId);
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(rail);
    return () => observer.disconnect();
  }, [viewerId, people.length]);
  if (!people.length) return null;
  return (
    <section ref={railRef} aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-4">
        <h2 id={titleId} className="text-base font-bold">{t('peopleSuggestionsTitle')}</h2>
        <Link to="/people" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">{t('seeAll')}</Link>
      </div>
      <ul className="suggestion-rail flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:px-4">
        {people.map((person, index) => <SuggestedPersonCard key={person.id} person={person} priority={priority && index < 3} onDismiss={onDismiss} dismissingId={dismissingId} />)}
      </ul>
    </section>
  );
}
