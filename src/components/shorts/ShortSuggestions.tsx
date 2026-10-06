import React, { useEffect, useId } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown } from 'lucide-react';
import { SuggestedCommunityCard, type CommunitySuggestionActions } from '../CommunitySuggestions';
import { markCommunitySuggestionsSeen, type SuggestedCommunity } from '../../lib/communitySuggestions';
import { SuggestedPersonCard } from '../PeopleSuggestions';
import { useLanguage } from '../../lib/LanguageContext';
import { markPeopleSuggestionsSeen, type SuggestedPerson } from '../../lib/peopleSuggestions';

function Slide({ title, href, empty, children, onContinue }: { title: string; href: string; empty: boolean; children: React.ReactNode; onContinue: () => void }) {
  const { t } = useLanguage(); const titleId = useId();
  return <section className="shorts-people-suggestions bg-black text-white" aria-labelledby={titleId}>
    <div className="flex w-full items-center justify-between gap-3 px-5">
      <h2 id={titleId} className="min-w-0 truncate text-xl font-bold">{t(title)}</h2>
      <Link to={href} className="shrink-0 text-sm font-bold text-[#1d9bf0]">{t('seeAll')}</Link>
    </div>
    {empty ? <p className="px-5 text-center text-sm text-[#d7dadc]">{t('peopleSuggestionsEmpty')}</p> : children}
    <button type="button" onClick={onContinue} className="mx-auto flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-bold text-white hover:bg-white/10">
      {t('peopleSuggestionsContinueShorts')} <ArrowDown size={18} />
    </button>
  </section>;
}

export function ShortPeopleSuggestions({ people, viewerId, active, onDismiss, dismissingId, onContinue }: {
  people: SuggestedPerson[]; viewerId: string; active: boolean;
  onDismiss: (id: string) => void; dismissingId?: string; onContinue: () => void;
}) {
  useEffect(() => { if (active && people.length) markPeopleSuggestionsSeen(viewerId); }, [active, viewerId, people.length]);
  return <Slide title="peopleSuggestionsTitle" href="/people" empty={!people.length} onContinue={onContinue}>
    <ul className="suggestion-rail shorts-people-rail">
      {people.map(person => <SuggestedPersonCard key={person.id} person={person} surface="shorts" active={active} onDismiss={onDismiss} dismissingId={dismissingId} />)}
    </ul>
  </Slide>;
}

export function ShortCommunitySuggestions({ communities, viewerId, active, onContinue, ...actions }: {
  communities: SuggestedCommunity[]; viewerId: string; active: boolean; onContinue: () => void;
} & CommunitySuggestionActions) {
  useEffect(() => { if (active && communities.length) markCommunitySuggestionsSeen(viewerId); }, [active, viewerId, communities.length]);
  return <Slide title="communitySuggestionsTitle" href="/discover-communities" empty={!communities.length} onContinue={onContinue}>
    <ul className="suggestion-rail shorts-people-rail shorts-community-rail">
      {communities.map(community => <SuggestedCommunityCard key={community.id} community={community} surface="shorts" active={active} {...actions} />)}
    </ul>
  </Slide>;
}
