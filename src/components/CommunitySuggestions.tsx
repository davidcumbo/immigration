import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Users, X } from 'lucide-react';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import { useLanguage } from '../lib/LanguageContext';
import { markCommunitySuggestionsSeen, type SuggestedCommunity } from '../lib/communitySuggestions';
import { markSuggestionRailShown } from '../lib/suggestionRailFocus';
import { recommendationReasonText } from '../lib/recommendations/reasons';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';
import { mediaSrc } from '../lib/platform';
import { formatCount } from '../lib/formatCount';
import { FEED_SUGGESTION_INSET_X } from '../lib/feedSideInset';

export interface CommunitySuggestionActions {
  onDismiss: (id: string) => void;
  onJoin: (id: string) => void;
  busy: boolean;
  dismissingId?: string;
  joiningId?: string;
}

export function SuggestedCommunityCard({ community, compact = false, borderless = false, feedStyle = 'mini', surface = compact ? 'communities' : 'home_feed', active = true, priority = false, ...actions }: {
  community: SuggestedCommunity; compact?: boolean; borderless?: boolean; feedStyle?: 'mini' | 'card'; surface?: string; active?: boolean; priority?: boolean;
} & CommunitySuggestionActions) {
  const { t, language } = useLanguage();
  const cardRef = useRef<HTMLLIElement>(null);
  const [failedImage, setFailedImage] = useState<string>();
  const flagCode = flagEmojiToCountryCode(community.flag || '');
  const imageUrl = flagCode ? `https://flagcdn.com/w160/${flagCode}.png` : community.flag ? undefined : community.bannerUrl;
  const reason = recommendationReasonText(community.reason, t) || t('communitySuggestionsTitle');
  useEffect(() => {
    const card = cardRef.current;
    if (!active || !card || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      recordImpressions('community', [community.id], surface);
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(card);
    return () => observer.disconnect();
  }, [community.id, surface, active]);
  const open = () => recordRecEvent({ type: 'recommendation_click', kind: 'community', id: community.id }, surface);
  const target = `/chat-group/${encodeURIComponent(community.id)}`;
  if (compact) {
    return (
      <li ref={cardRef} className="suggestion-card suggestion-card--row flex min-w-0 flex-col gap-2 py-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link to={target} onClick={open} aria-label={community.name}
            className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2">
            {imageUrl && failedImage !== imageUrl
              ? <img src={mediaSrc(imageUrl)} srcSet={flagCode ? `https://flagcdn.com/w320/${flagCode}.png 2x` : undefined} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setFailedImage(imageUrl)} />
              : community.flag ? <span aria-hidden="true" className="max-w-full text-3xl leading-none">{community.flag}</span>
              : <Users size={28} className="text-muted-foreground" />}
          </Link>
          <Link to={target} onClick={open} className="min-w-0 flex-1">
            <p className="text-[length:calc(clamp(0.75rem,3.3vw,0.875rem)*var(--a11y-text,1))] font-bold leading-tight text-foreground sm:text-base">{community.name}</p>
            {community.members !== null && <p className="mt-1 text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-tight text-muted-foreground sm:text-xs">{formatCount(community.members, language)} {t('members')}</p>}
            <p className="mt-1 text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-snug text-muted-foreground sm:text-xs">{reason}</p>
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => actions.onJoin(community.id)} disabled={actions.busy} data-guide="community-join"
            aria-label={`${t('communitySuggestionJoin')}: ${community.name}`}
            className="suggestion-card-action flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border-0 bg-accent px-2 text-[length:calc(clamp(0.625rem,2.6vw,0.6875rem)*var(--a11y-text,1))] font-bold tracking-normal text-black hover:bg-accent-hover disabled:opacity-50 sm:flex-none sm:px-3 sm:text-sm">
            {actions.joiningId === community.id && <Loader2 size={16} className="shrink-0 animate-spin" />}
            <span className="min-w-0">{t('communitySuggestionJoin')}</span>
          </button>
          <button type="button" onClick={() => actions.onDismiss(community.id)} disabled={actions.busy}
            aria-label={`${t('communitySuggestionDismiss')}: ${community.name}`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:opacity-50">
            {actions.dismissingId === community.id ? <Loader2 size={18} className="animate-spin" /> : <X size={18} />}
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
      <li ref={cardRef} className="suggestion-card suggestion-card--rail suggestion-card--feed suggestion-card--mini relative flex w-[88px] shrink-0 snap-start flex-col items-center overflow-hidden border-0 bg-transparent p-0 text-left shadow-none outline-none ring-0">
        <Link
          to={target}
          onClick={open}
          aria-label={community.name}
          className="suggestion-card-face flex w-full flex-col items-center gap-1.5"
        >
          <span className={`suggestion-avatar flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full sm:h-16 sm:w-16 ${avatarTone}`}>
            {imageUrl && failedImage !== imageUrl
              ? <img src={mediaSrc(imageUrl)} srcSet={flagCode ? `https://flagcdn.com/w320/${flagCode}.png 2x` : undefined} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" referrerPolicy="no-referrer" className="suggestion-avatar-face h-full w-full object-cover" onError={() => setFailedImage(imageUrl)} />
              : community.flag ? <span aria-hidden="true" className="max-w-full text-2xl leading-none sm:text-3xl">{community.flag}</span>
              : <Users size={28} className="text-muted-foreground" />}
          </span>
          <p className={`suggestion-name w-full text-center text-[length:calc(0.6875rem*var(--a11y-text,1))] font-bold leading-tight ${nameTone}`}>
            {community.name}
          </p>
        </Link>
      </li>
    );
  }

  const avatar = (
    <Link to={target} onClick={open} aria-label={community.name}
      className={`suggestion-avatar mt-4 mb-2 flex h-[160px] w-[160px] shrink-0 items-center justify-center overflow-hidden rounded-full ${avatarTone}`}>
      {imageUrl && failedImage !== imageUrl
        ? <img src={mediaSrc(imageUrl)} srcSet={flagCode ? `https://flagcdn.com/w320/${flagCode}.png 2x` : undefined} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" referrerPolicy="no-referrer" className="suggestion-avatar-face h-full w-full object-cover" onError={() => setFailedImage(imageUrl)} />
        : community.flag ? <span aria-hidden="true" className="max-w-full text-6xl leading-none">{community.flag}</span>
        : <Users size={64} className="h-16 w-16 text-white/65" />}
    </Link>
  );

  const copy = (
    <Link to={target} onClick={open} className="mb-1 w-full min-w-0 shrink-0 px-0.5 text-center">
      <p className={`suggestion-name text-[length:calc(clamp(0.75rem,2.8vw,0.8125rem)*var(--a11y-text,1))] font-bold leading-5 ${nameTone}`}>{community.name}</p>
      {community.members !== null && <p className={`mt-1 truncate text-[length:calc(clamp(0.625rem,2.3vw,0.6875rem)*var(--a11y-text,1))] leading-4 ${reasonTone}`}>{formatCount(community.members, language)} {t('members')}</p>}
      <p className={`suggestion-reason mt-1 text-[length:calc(clamp(0.625rem,2.3vw,0.6875rem)*var(--a11y-text,1))] leading-4 ${reasonTone}`}>{reason}</p>
    </Link>
  );

  const dismiss = (
    <button type="button" onClick={() => actions.onDismiss(community.id)} disabled={actions.busy}
      aria-label={`${t('communitySuggestionDismiss')}: ${community.name}`}
      className={`absolute right-1.5 top-1.5 z-[2] flex h-8 w-8 items-center justify-center rounded-full disabled:opacity-50 ${dismissTone}`}>
      {actions.dismissingId === community.id ? <Loader2 size={16} className="animate-spin" /> : <X size={16} strokeWidth={2} />}
    </button>
  );

  const joinClass =
    'suggestion-card-action flex w-full min-w-0 max-w-full items-center justify-center gap-1 border-0 bg-accent font-bold tracking-normal text-black hover:bg-accent-hover disabled:opacity-50';

  const join = (extraClass = '') => (
    <button type="button" onClick={() => actions.onJoin(community.id)} disabled={actions.busy} data-guide="community-join"
      aria-label={`${t('communitySuggestionJoin')}: ${community.name}`}
      className={`${joinClass}${extraClass ? ` ${extraClass}` : ''}`}>
      {actions.joiningId === community.id && <Loader2 size={16} className="shrink-0 animate-spin" />}
      <span className="min-w-0">{t('communitySuggestionJoin')}</span>
    </button>
  );

  // Feed can still use the full card shape with the action tucked under the face curve.
  if (!borderless) {
    return (
      <li ref={cardRef} className="suggestion-card suggestion-card--rail suggestion-card--feed relative flex h-[318px] w-[212px] shrink-0 snap-start flex-col items-stretch overflow-hidden border-0 bg-transparent p-0 text-foreground shadow-none outline-none ring-0">
        <div className="suggestion-card-face relative z-[1] flex min-h-0 w-full flex-1 flex-col items-center overflow-hidden rounded-[var(--ui-radius)] bg-surface-2 p-3">
          {dismiss}
          {avatar}
          {copy}
        </div>
        <div className="suggestion-card-action-slot relative z-0 w-full shrink-0">
          {join('suggestion-card-action--comment')}
        </div>
      </li>
    );
  }

  // Shorts glass tiles keep the taller portrait + Aderir.
  return (
    <li ref={cardRef} className="suggestion-card suggestion-card--rail suggestion-card--on-glass relative flex h-[318px] w-[212px] shrink-0 snap-start flex-col items-center overflow-hidden border-0 bg-transparent p-3 shadow-none outline-none ring-0">
      {dismiss}
      {avatar}
      {copy}
      <div className="suggestion-card-action-slot mt-auto w-full shrink-0">{join()}</div>
    </li>
  );
}

export function CommunitySuggestions({ communities, viewerId, priority = false, feedStyle = 'mini', ...actions }: {
  communities: SuggestedCommunity[]; viewerId?: string; priority?: boolean; feedStyle?: 'mini' | 'card';
} & CommunitySuggestionActions) {
  const { t } = useLanguage();
  const titleId = useId();
  const railRef = useRef<HTMLElement>(null);
  const hasCommunities = communities.length > 0;
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !viewerId || !hasCommunities || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      markCommunitySuggestionsSeen(viewerId);
      markSuggestionRailShown(viewerId, 'communities');
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(rail);
    return () => observer.disconnect();
    // hasCommunities (not communities.length) — growth must not remount mark-seen.
  }, [viewerId, hasCommunities]);
  if (!communities.length) return null;
  return (
    <section ref={railRef} aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className={`mb-2 flex items-center justify-between gap-3 ${FEED_SUGGESTION_INSET_X}`}>
        <h2 id={titleId} className="text-base font-bold">{t('communitySuggestionsTitle')}</h2>
        <Link to="/discover-communities" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">{t('seeAll')}</Link>
      </div>
      {/* Same lateral inset as Notifications page chrome (`mx-4` / FEED_SUGGESTION_INSET). */}
      <ul
        className={`suggestion-rail flex snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain ${FEED_SUGGESTION_INSET_X} pb-1 sm:gap-3`}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {communities.map((community, index) => <SuggestedCommunityCard key={community.id} community={community} priority={priority && index < 3} feedStyle={feedStyle} {...actions} />)}
      </ul>
    </section>
  );
}
