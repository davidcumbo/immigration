import React from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { TurismoStories } from '../components/TurismoStories';
import { TurismoJourneyList } from '../components/TurismoJourneyList';
import { Plus } from 'lucide-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { TurismoJourney } from '../types/turismo';
import { PageHeader } from '../components/ui/PageHeader';
import { UiCard, UiRow, UiSectionLabel, UiSegmented } from '../components/ui/Surface';

export function TurismoPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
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
  // The journey editor draws the reference screen's own bar (cancel, title, save).
  // A page never shows two headers, so this one stands down while that is open.
  const [isEditingJourney, setIsEditingJourney] = React.useState(false);
  // The "create" row is the page's; the list owns the editor it opens (it counts the requests).
  const [createRequest, setCreateRequest] = React.useState(0);

  // Preserve old shared links without mounting the journey list (and therefore
  // without querying every journey) before opening the dedicated detail route.
  const legacyJourneyId = searchParams.get('journey');
  if (legacyJourneyId) {
    return <Navigate to={`/turismo/jornada/${legacyJourneyId}`} replace />;
  }

  const showsList = !hasActiveJourney && !isEditingJourney;

  return (
    <div className="ui-page">
      {/* Laid out exactly as /profile/edit: the bar (a round control, the title, a
          round control's worth of space), then the switch between the page's two
          views centred under it, then the content. The editor puts no subtitle in
          its bar and neither does this. */}
      <div className="ui-shell ui-shell--wide">
        {!isEditingJourney && (
          <PageHeader
            backTo={hasActiveJourney ? undefined : '/'}
            onBack={() => {
              setActiveJourney(null);
              setHasActiveJourney(false);
            }}
            title={t('turismo')}
            right={activeTab === 'stories' ? (
              <button
                type="button"
                onClick={() => setIsPosting(true)}
                className="ui-control ui-control--primary"
                aria-label={t('newPostBtn')}
              >
                <Plus size={20} strokeWidth={2.5} />
              </button>
            ) : undefined}
          />
        )}

        {showsList && (
          <>
            <div className="mb-4 flex justify-center">
              <UiSegmented<'journeys' | 'stories'>
                options={['journeys', 'stories']}
                value={activeTab}
                onChange={setActiveTab}
                renderLabel={(tab) => (tab === 'journeys' ? t('journeysTab') : t('storiesTab'))}
              />
            </div>

            {/* A group of the page, introduced the way the platform's lists are: its name, then its rows. */}
            <UiSectionLabel>{activeTab === 'stories' ? t('storiesTab') : t('journeysTab')}</UiSectionLabel>
            {activeTab === 'journeys' && (
              <UiCard>
                <UiRow title={t('discoverShareAchievements')}>
                  {user && (
                    <button
                      type="button"
                      onClick={() => setCreateRequest((count) => count + 1)}
                      data-guide="turismo-create"
                      aria-label={t('createExperienceBtn')}
                      className="ui-pill ui-pill--primary shrink-0"
                    >
                      {t('createExperienceBtn')}
                    </button>
                  )}
                </UiRow>
              </UiCard>
            )}
          </>
        )}

        {activeTab === 'stories' ? (
          <TurismoStories
            isPostingExternal={isPosting}
            onClosePosting={() => setIsPosting(false)}
          />
        ) : (
          <TurismoJourneyList
            onActiveJourneyChange={setHasActiveJourney}
            onEditingChange={setIsEditingJourney}
            activeJourney={activeJourney}
            setActiveJourney={setActiveJourney}
            createRequest={createRequest}
          />
        )}
      </div>
    </div>
  );
}
