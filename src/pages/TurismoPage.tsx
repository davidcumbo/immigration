import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { TurismoStories } from '../components/TurismoStories';
import { TurismoJourneyList } from '../components/TurismoJourneyList';
import { MapPin, Globe, Camera, ArrowLeft, Plus } from 'lucide-react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { TurismoJourney } from '../types/turismo';
import { PageHeader } from '../components/ui/PageHeader';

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
    <div className="min-h-screen bg-background pb-32">
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        <PageHeader
          backTo={hasActiveJourney ? undefined : '/'}
          onBack={() => {
            setActiveJourney(null);
            setHasActiveJourney(false);
          }}
          icon={<Globe className="text-accent shrink-0" size={28} />}
          title={t('turismo')}
          subtitle={t('tourismExperiencesTitle')}
          right={(
            <div className="flex items-center gap-3 flex-wrap w-full md:w-auto">
            {/* Top level tabs */}
            {!hasActiveJourney && (
              <div className="flex gap-1.5 bg-surface p-1.5 border border-border rounded-sm shrink-0 w-full md:w-[320px]">
                <button
                  onClick={() => setActiveTab('journeys')}
                  className={`flex-1 py-2 text-sm font-semibold rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'journeys'
                      ? 'bg-accent text-black font-bold'
                      : 'text-muted-foreground hover:text-foreground bg-transparent'
                  }`}
                >
                  {t('journeysTab')}
                </button>
                <button
                  onClick={() => setActiveTab('stories')}
                  className={`flex-1 py-2 text-sm font-semibold rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'stories'
                      ? 'bg-accent text-black font-bold'
                      : 'text-muted-foreground hover:text-foreground bg-transparent'
                  }`}
                >
                  {t('storiesTab')}
                </button>
              </div>
            )}

            {/* Posting button for stories */}
            {activeTab === 'stories' && (
              <button 
                onClick={async () => {
                  setIsPosting(true);
                }}
                className="px-5 py-3 bg-accent text-black font-bold text-sm rounded-sm hover:bg-accent-hover transition-all flex items-center gap-2"
              >
                <Plus size={18} /> {t('newPostBtn')}
              </button>
            )}
            </div>
          )}
        />
      </div>

      <div className="max-w-7xl mx-auto px-1 sm:px-4 md:px-8">
        <div className="pt-6 pb-12">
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
