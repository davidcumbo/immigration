import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import { SuggestedCommunityCard, type CommunitySuggestionActions } from '../CommunitySuggestions';
import { markCommunitySuggestionsSeen, type SuggestedCommunity } from '../../lib/communitySuggestions';
import { SuggestedPersonCard } from '../PeopleSuggestions';
import { useLanguage } from '../../lib/LanguageContext';
import { markPeopleSuggestionsSeen, type SuggestedPerson } from '../../lib/peopleSuggestions';
import { markSuggestionRailShown } from '../../lib/suggestionRailFocus';
import { flagEmojiToCountryCode } from '../../lib/flagEmoji';
import { mediaSrc } from '../../lib/platform';

const DEFAULT_PAGE_SIZE = 4;

function chunkPages<T>(items: T[], size: number): T[][] {
  if (!items.length) return [];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

function communityGlowUrl(community: SuggestedCommunity): string | null {
  const code = flagEmojiToCountryCode(community.flag || '');
  if (code) return `https://flagcdn.com/w160/${code}.png`;
  return community.bannerUrl || null;
}

/**
 * Soft colour wash behind the tiles: large, heavily blurred portraits/flags so the
 * slide picks up the same hues as the suggestions (liquid glass over a tinted canvas).
 */
function SuggestionAmbient({ urls }: { urls: Array<string | null | undefined> }) {
  const srcs = urls.filter((url): url is string => Boolean(url)).slice(0, 4);
  if (!srcs.length) {
    return <div className="shorts-suggestion-ambient shorts-suggestion-ambient--fallback" aria-hidden="true" />;
  }
  return (
    <div className="shorts-suggestion-ambient" aria-hidden="true">
      {srcs.map((url, index) => (
        <img
          key={`${url}-${index}`}
          src={mediaSrc(url)}
          alt=""
          className={`shorts-suggestion-ambient-blob shorts-suggestion-ambient-blob--${index}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
        />
      ))}
      <div className="shorts-suggestion-ambient-veil" />
    </div>
  );
}

/** Horizontal pages of a 2×2 tile grid — swipe between pages; dots mark the active page. */
function SuggestionPages({ children }: { children: React.ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const pageCount = React.Children.count(children);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || pageCount <= 1) return;
    const onScroll = () => {
      const width = root.clientWidth || 1;
      setPage(Math.max(0, Math.min(pageCount - 1, Math.round(root.scrollLeft / width))));
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => root.removeEventListener('scroll', onScroll);
  }, [pageCount]);

  return (
    <div className="shorts-suggestion-board">
      <div ref={scrollerRef} className="shorts-suggestion-pages">
        {children}
      </div>
      {pageCount > 1 && (
        <div className="shorts-suggestion-dots" role="tablist" aria-label="Páginas">
          {Array.from({ length: pageCount }, (_, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-selected={index === page}
              aria-label={`Página ${index + 1}`}
              className={index === page ? 'shorts-suggestion-dot shorts-suggestion-dot--active' : 'shorts-suggestion-dot'}
              onClick={() => {
                const root = scrollerRef.current;
                if (!root) return;
                root.scrollTo({ left: index * root.clientWidth, behavior: 'smooth' });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Slide({ title, href, empty, glowUrls, continueLabel, children, onContinue }: {
  title: string;
  href: string;
  empty: boolean;
  glowUrls: Array<string | null | undefined>;
  continueLabel: string;
  children: React.ReactNode;
  onContinue: () => void;
}) {
  const { t } = useLanguage();
  const titleId = useId();
  return (
    <section className="shorts-people-suggestions text-white" aria-labelledby={titleId}>
      <SuggestionAmbient urls={glowUrls} />
      <div className="shorts-suggestion-foreground">
        <div className="flex w-full items-center justify-between gap-3 px-5">
          <h2 id={titleId} className="min-w-0 truncate text-xl font-bold">{t(title)}</h2>
          <Link to={href} className="shrink-0 text-sm font-bold text-accent">{t('seeAll')}</Link>
        </div>
        {empty ? <p className="px-5 text-center text-sm text-[#d7dadc]">{t('peopleSuggestionsEmpty')}</p> : children}
        <button
          type="button"
          onClick={onContinue}
          className="mx-auto flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-white hover:bg-white/10"
        >
          {t(continueLabel)} <ArrowDown size={18} />
        </button>
      </div>
    </section>
  );
}

export function ShortPeopleSuggestions({ people, viewerId, active, onDismiss, dismissingId, onContinue, surface = 'shorts', continueLabel = 'peopleSuggestionsContinueShorts', borderless = true, pageSize = DEFAULT_PAGE_SIZE }: {
  people: SuggestedPerson[]; viewerId: string; active: boolean;
  onDismiss: (id: string) => void; dismissingId?: string; onContinue: () => void;
  surface?: string; continueLabel?: string; borderless?: boolean;
  /** Cards per swipe page. Stories pass 1; Shorts keep the 2×2 board (4). */
  pageSize?: number;
}) {
  const size = Math.max(1, pageSize);
  const hasPeople = people.length > 0;
  useEffect(() => {
    if (!active || !hasPeople) return;
    markPeopleSuggestionsSeen(viewerId);
    markSuggestionRailShown(viewerId, 'people');
  }, [active, viewerId, hasPeople]);
  const pages = useMemo(() => chunkPages(people, size), [people, size]);
  const glowUrls = useMemo(() => people.slice(0, Math.min(4, size)).map((person) => person.avatarUrl), [people, size]);
  const pageClass = size === 1 ? 'shorts-suggestion-page shorts-suggestion-page--single' : 'shorts-suggestion-page';
  return (
    <Slide title="peopleSuggestionsTitle" href="/people" empty={!people.length} glowUrls={glowUrls} continueLabel={continueLabel} onContinue={onContinue}>
      <SuggestionPages>
        {pages.map((page, pageIndex) => (
          <ul key={pageIndex} className={pageClass}>
            {page.map((person) => (
              <SuggestedPersonCard
                key={person.id}
                person={person}
                surface={surface}
                borderless={borderless}
                active={active}
                onDismiss={onDismiss}
                dismissingId={dismissingId}
              />
            ))}
          </ul>
        ))}
      </SuggestionPages>
    </Slide>
  );
}

export function ShortCommunitySuggestions({ communities, viewerId, active, onContinue, surface = 'shorts', continueLabel = 'peopleSuggestionsContinueShorts', ...actions }: {
  communities: SuggestedCommunity[]; viewerId: string; active: boolean; onContinue: () => void;
  surface?: string; continueLabel?: string;
} & CommunitySuggestionActions) {
  const hasCommunities = communities.length > 0;
  useEffect(() => {
    if (!active || !hasCommunities) return;
    markCommunitySuggestionsSeen(viewerId);
    markSuggestionRailShown(viewerId, 'communities');
  }, [active, viewerId, hasCommunities]);
  const pages = useMemo(() => chunkPages(communities, DEFAULT_PAGE_SIZE), [communities]);
  const glowUrls = useMemo(() => communities.slice(0, 4).map(communityGlowUrl), [communities]);
  return (
    <Slide title="communitySuggestionsTitle" href="/discover-communities" empty={!communities.length} glowUrls={glowUrls} continueLabel={continueLabel} onContinue={onContinue}>
      <SuggestionPages>
        {pages.map((page, pageIndex) => (
          <ul key={pageIndex} className="shorts-suggestion-page">
            {page.map((community) => (
              <SuggestedCommunityCard
                key={community.id}
                community={community}
                surface={surface}
                borderless
                active={active}
                {...actions}
              />
            ))}
          </ul>
        ))}
      </SuggestionPages>
    </Slide>
  );
}
