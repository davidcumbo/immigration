import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Users, X } from 'lucide-react';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import { useLanguage } from '../lib/LanguageContext';
import { markCommunitySuggestionsSeen, type SuggestedCommunity } from '../lib/communitySuggestions';
import { recommendationReasonText } from '../lib/recommendations/reasons';
import { recordImpressions, recordRecEvent } from '../lib/recommendations/signals';
import { mediaSrc } from '../lib/platform';

export interface CommunitySuggestionActions {
  onDismiss: (id: string) => void;
  onJoin: (id: string) => void;
  busy: boolean;
  dismissingId?: string;
  joiningId?: string;
}

export function SuggestedCommunityCard({ community, compact = false, surface = compact ? 'communities' : 'home_feed', active = true, priority = false, ...actions }: {
  community: SuggestedCommunity; compact?: boolean; surface?: string; active?: boolean; priority?: boolean;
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
  return (
    <li ref={cardRef} className={compact
      ? 'suggestion-card suggestion-card--row flex min-w-0 items-center gap-2 py-4 sm:gap-3'
      : 'suggestion-card suggestion-card--rail relative flex h-[166px] w-[108px] shrink-0 snap-start flex-col rounded-xl border border-accent bg-accent text-accent-foreground p-2 sm:h-[236px] sm:w-[154px] sm:p-3'}>
      <Link to={target} onClick={open} aria-label={community.name}
        className={compact ? 'flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2' : 'mb-1 flex h-12 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-accent-foreground/10 sm:h-[88px]'}>
        {imageUrl && failedImage !== imageUrl
          ? <img src={mediaSrc(imageUrl)} alt="" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} referrerPolicy="no-referrer" className={`h-full w-full ${flagCode ? 'object-contain' : 'object-cover'}`} onError={() => setFailedImage(imageUrl)} />
          : community.flag ? <span aria-hidden="true" className="max-w-full truncate text-3xl leading-none sm:text-4xl">{community.flag}</span>
          : <Users size={28} className={compact ? "text-muted-foreground" : "h-6 w-6 text-accent-foreground/65 sm:h-9 sm:w-9"} />}
      </Link>
      <Link to={target} onClick={open} className={compact ? 'min-w-0 flex-1' : 'mb-1 min-h-0 min-w-0 flex-1 overflow-hidden'}>
        <p className={compact ? "truncate text-[length:calc(clamp(0.75rem,3.3vw,0.875rem)*var(--a11y-text,1))] font-bold leading-tight text-foreground sm:text-base" : "truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] font-bold leading-4 text-accent-foreground sm:text-sm sm:leading-5"} title={community.name}>{community.name}</p>
        {community.members !== null && <p className={compact ? "mt-1 truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-tight text-muted-foreground sm:text-xs" : "mt-0.5 truncate text-[length:calc(clamp(0.5625rem,2.3vw,0.625rem)*var(--a11y-text,1))] leading-3 text-accent-foreground/75 sm:mt-1 sm:fs-11 sm:leading-4"}>{community.members.toLocaleString(language)} {t('members')}</p>}
        <p className={compact ? "mt-1 truncate text-[length:calc(clamp(0.625rem,2.8vw,0.75rem)*var(--a11y-text,1))] leading-tight text-muted-foreground sm:text-xs" : "mt-0.5 truncate text-[length:calc(clamp(0.5625rem,2.3vw,0.625rem)*var(--a11y-text,1))] leading-3 text-accent-foreground/75 sm:mt-1 sm:fs-11 sm:leading-4"} title={reason}>{reason}</p>
        {!compact && community.description && <p className="mt-1 hidden truncate text-[length:calc(clamp(0.5625rem,2.3vw,0.625rem)*var(--a11y-text,1))] leading-3 text-accent-foreground/75 sm:block">{community.description}</p>}
      </Link>
      <button type="button" onClick={() => actions.onJoin(community.id)} disabled={actions.busy} data-guide="community-join"
        aria-label={`${t('communitySuggestionJoin')}: ${community.name}`}
        className={`suggestion-card-action ${compact ? 'min-h-10 w-[clamp(5.5rem,25vw,7rem)] shrink-0 rounded-lg px-1 text-[length:calc(clamp(0.625rem,2.6vw,0.6875rem)*var(--a11y-text,1))] sm:w-auto sm:px-3 sm:text-sm bg-accent text-black hover:bg-accent-hover' : 'mt-auto min-h-8 w-full shrink-0 rounded-md px-1 text-[length:calc(clamp(0.5625rem,2.35vw,0.625rem)*var(--a11y-text,1))] sm:text-xs bg-foreground text-background hover:opacity-90'} flex min-w-0 max-w-full items-center justify-center gap-1 whitespace-nowrap font-bold leading-tight tracking-normal disabled:opacity-50`}>
        {actions.joiningId === community.id && <Loader2 size={16} className="shrink-0 animate-spin" />}
        <span className="min-w-0 truncate">{t('communitySuggestionJoin')}</span>
      </button>
      <button type="button" onClick={() => actions.onDismiss(community.id)} disabled={actions.busy}
        aria-label={`${t('communitySuggestionDismiss')}: ${community.name}`}
        className={`${compact ? 'h-9 w-9 shrink-0 text-muted-foreground hover:bg-foreground/10 hover:text-foreground' : 'absolute right-0 top-0 h-7 w-7 text-accent-foreground/75 hover:bg-accent-foreground/10 hover:text-accent-foreground sm:right-0.5 sm:top-0.5 sm:h-8 sm:w-8'} flex items-center justify-center rounded-full disabled:opacity-50`}>
        {actions.dismissingId === community.id ? <Loader2 size={18} className="animate-spin" /> : <X size={18} />}
      </button>
    </li>
  );
}

export function CommunitySuggestions({ communities, viewerId, priority = false, ...actions }: {
  communities: SuggestedCommunity[]; viewerId?: string; priority?: boolean;
} & CommunitySuggestionActions) {
  const { t } = useLanguage();
  const titleId = useId();
  const railRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !viewerId || !communities.length || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      markCommunitySuggestionsSeen(viewerId);
      observer.disconnect();
    }, { threshold: 0.5 });
    observer.observe(rail);
    return () => observer.disconnect();
  }, [viewerId, communities.length]);
  if (!communities.length) return null;
  return (
    <section ref={railRef} aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-xl bg-background py-3 text-foreground">
      <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-4">
        <h2 id={titleId} className="text-base font-bold">{t('communitySuggestionsTitle')}</h2>
        <Link to="/discover-communities" className="shrink-0 text-sm font-bold text-accent hover:text-accent-hover">{t('seeAll')}</Link>
      </div>
      <ul className="suggestion-rail flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-3 pb-1 sm:px-4">
        {communities.map((community, index) => <SuggestedCommunityCard key={community.id} community={community} priority={priority && index < 3} {...actions} />)}
      </ul>
    </section>
  );
}
