import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { TurismoStories } from '../components/TurismoStories';
import { TurismoJourneyList } from '../components/TurismoJourneyList';
import { MapPin, Globe, Camera, ArrowLeft, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { TurismoJourney } from '../types/turismo';

export function TurismoPage() {
  const { t } = useLanguage();
  const [isPosting, setIsPosting] = React.useState(false);
  const [searchParams] = useSearchParams();
  // A `?post=` link points at one specific story — arriving from a story pin on
  // the map, or from a share link. Landing on Journeys would leave that link
  // doing nothing, since TurismoStories isn't even mounted on that tab.
  const [activeTab, setActiveTab] = React.useState<'journeys' | 'stories'>(
    searchParams.get('post') ? 'stories' : 'journeys'
  );
  const [hasActiveJourney, setHasActiveJourney] = React.useState(false);
  const [activeJourney, setActiveJourney] = React.useState<TurismoJourney | null>(null);

  return (
    <div className="min-h-screen bg-background pb-32">
      {/* Header - Styled like CommunityPage */}
      <div className="max-w-7xl mx-auto px-1 sm:px-4 relative z-10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              {hasActiveJourney ? (
                <button
                  onClick={() => {
                    setActiveJourney(null);
                    setHasActiveJourney(false);
                  }}
                  className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-slate-400 hover:text-foreground"
                >
                  <ArrowLeft size={24} />
                </button>
              ) : (
                <Globe className="hidden md:block text-accent shrink-0" size={28} />
              )}
              <h1 className="hidden md:block text-base font-semibold text-foreground translate-y-[8px]">
                {t('turismo')}
              </h1>
            </div>
            <p className="hidden md:block text-muted-foreground text-sm font-semibold ml-11">
              {t('tourismExperiencesTitle')}
            </p>
          </div>

          <div className="flex items-center gap-4 flex-wrap w-full md:w-auto">
            {/* Top level tabs */}
            {!hasActiveJourney && (
              <div className="flex gap-1.5 bg-surface p-1.5 border border-border rounded-sm shrink-0 w-full md:w-[320px]">
                <button
                  onClick={() => setActiveTab('journeys')}
                  className={`flex-1 py-2 text-sm font-semibold rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'journeys'
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:text-foreground bg-transparent'
                  }`}
                >
                  {t('journeysTab')}
                </button>
                <button
                  onClick={() => setActiveTab('stories')}
                  className={`flex-1 py-2 text-sm font-semibold rounded-sm transition-all flex items-center justify-center gap-1 ${
                    activeTab === 'stories'
                      ? 'bg-accent text-accent-foreground'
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
                className="px-6 py-4 bg-milk text-slate-900 font-semibold text-sm rounded-sm hover:opacity-90 transition-all flex items-center gap-3"
              >
                <Plus size={18} /> {t('newPostBtn')}
              </button>
            )}
          </div>
        </div>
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

