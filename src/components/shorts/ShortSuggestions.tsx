import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import { SuggestedCommunityCard, type CommunitySuggestionActions } from '../CommunitySuggestions';
import { markCommunitySuggestionsSeen, type SuggestedCommunity } from '../../lib/communitySuggestions';
import { SuggestedPersonCard } from '../PeopleSuggestions';
import { useLanguage } from '../../lib/LanguageContext';
import { markPeopleSuggestionsSeen, type SuggestedPerson } from '../../lib/peopleSuggestions';

const PAGE_SIZE = 4;

function chunkPages<T>(items: T[], size: number): T[][] {
  if (!items.length) return [];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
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
      <div ref={scrollerRef} className="shorts-suggestion-pages suggestion-rail">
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

function Slide({ title, href, empty, children, onContinue }: {
  title: string; href: string; empty: boolean; children: React.ReactNode; onContinue: () => void;
}) {
  const { t } = useLanguage();
  const titleId = useId();
  return (
    <section className="shorts-people-suggestions bg-black text-white" aria-labelledby={titleId}>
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
        {t('peopleSuggestionsContinueShorts')} <ArrowDown size={18} />
      </button>
    </section>
  );
}

export function ShortPeopleSuggestions({ people, viewerId, active, onDismiss, dismissingId, onContinue }: {
  people: SuggestedPerson[]; viewerId: string; active: boolean;
  onDismiss: (id: string) => void; dismissingId?: string; onContinue: () => void;
}) {
  useEffect(() => { if (active && people.length) markPeopleSuggestionsSeen(viewerId); }, [active, viewerId, people.length]);
  const pages = useMemo(() => chunkPages(people, PAGE_SIZE), [people]);
  return (
    <Slide title="peopleSuggestionsTitle" href="/people" empty={!people.length} onContinue={onContinue}>
      <SuggestionPages>
        {pages.map((page, pageIndex) => (
          <ul key={pageIndex} className="shorts-suggestion-page">
            {page.map((person) => (
              <SuggestedPersonCard
                key={person.id}
                person={person}
                surface="shorts"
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

export function ShortCommunitySuggestions({ communities, viewerId, active, onContinue, ...actions }: {
  communities: SuggestedCommunity[]; viewerId: string; active: boolean; onContinue: () => void;
} & CommunitySuggestionActions) {
  useEffect(() => { if (active && communities.length) markCommunitySuggestionsSeen(viewerId); }, [active, viewerId, communities.length]);
  const pages = useMemo(() => chunkPages(communities, PAGE_SIZE), [communities]);
  return (
    <Slide title="communitySuggestionsTitle" href="/discover-communities" empty={!communities.length} onContinue={onContinue}>
      <SuggestionPages>
        {pages.map((page, pageIndex) => (
          <ul key={pageIndex} className="shorts-suggestion-page">
            {page.map((community) => (
              <SuggestedCommunityCard
                key={community.id}
                community={community}
                surface="shorts"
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
