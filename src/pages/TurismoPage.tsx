import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { TurismoStories } from '../components/TurismoStories';
import { TurismoJourneyList } from '../components/TurismoJourneyList';
import { Plus } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { TurismoJourney } from '../types/turismo';
import { PageHeader } from '../components/ui/PageHeader';
import { UiSegmented } from '../components/ui/Surface';

export function TurismoPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  // `?compose=1` opens the story composer straight away — the "+" on the feed's
  // stories gallery, which has nowhere of its own to post from.
  const [isPosting, setIsPosting] = React.useState(searchParams.get('compose') === '1');
  // A `?post=` link points at one specific story — arriving from a story pin on
  // the map, from the feed's stories gallery, or from a share link. Landing on
  // Journeys would leave that link doing nothing, since TurismoStories isn't
  // even mounted on that tab; `?tab=stories` asks for the same tab outright.
  const [activeTab, setActiveTab] = React.useState<'journeys' | 'stories'>(
    searchParams.get('post') || searchParams.get('tab') === 'stories' || searchParams.get('compose') === '1'
      ? 'stories'
      : 'journeys'
  );
  const [hasActiveJourney, setHasActiveJourney] = React.useState(false);
  const [activeJourney, setActiveJourney] = React.useState<TurismoJourney | null>(null);

  // Preserve old shared links without mounting the journey list (and therefore
  // without querying every journey) before opening the dedicated detail route.
  const legacyJourneyId = searchParams.get('journey');
  if (legacyJourneyId) {
    return <Navigate to={`/turismo/jornada/${legacyJourneyId}`} replace />;
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-24 sm:pb-28">
      <div className="relative z-10 mx-auto max-w-7xl px-3 sm:px-5 lg:px-8">
        <PageHeader
          backTo={hasActiveJourney ? undefined : '/'}
          onBack={() => {
            setActiveJourney(null);
            setHasActiveJourney(false);
          }}
          title={t('turismo')}
          subtitle={t('tourismExperiencesTitle')}
          right={(
            <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:justify-end">
              {/* Same switch the editor uses for Avatar|Cartaz: two views of one page. */}
              {!hasActiveJourney && (
                <UiSegmented<'journeys' | 'stories'>
                  options={['journeys', 'stories']}
                  value={activeTab}
                  onChange={setActiveTab}
                  renderLabel={(tab) => (tab === 'journeys' ? t('journeysTab') : t('storiesTab'))}
                />
              )}

              {activeTab === 'stories' && (
                <button type="button" onClick={() => setIsPosting(true)} className="ui-pill ui-pill--primary">
                  <Plus size={15} strokeWidth={2.5} /> {t('newPostBtn')}
                </button>
              )}
            </div>
          )}
        />
      </div>

      <div className="mx-auto max-w-7xl px-3 sm:px-5 lg:px-8">
        <div className="pb-10 pt-3 sm:pt-5">
          {activeTab === 'stories' ? (
            <TurismoStories 
              isPostingExternal={isPosting} 
              onClosePosting={() => setIsPosting(false)} 
            />
          ) : (
            <TurismoJourneyList 
              onActiveJourneyChange={setHasActiveJourney} 
              activeJourney={activeJourney}
              setActiveJourney={setActiveJourney}
            />
          )}
        </div>
      </div>
    </div>
  );
}
