import { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronRight, Globe2, RefreshCw, Route, Share2 } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { JourneyShareModal } from '../components/JourneyShareModal';
import { TurismoJourneyMap } from '../components/TurismoJourneyMap';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { UiCard, UiEmptyState, UiSectionLabel } from '../components/ui/Surface';
import '../components/ui/listRows.css';
import '../components/journey/journey.css';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import {
  turismoJourneyDetailQueryOptions,
  updateCachedTurismoJourneySteps,
  type TurismoJourneyDetailData,
} from '../lib/turismoJourneyQuery';
import { parseStepDescription } from '../types/turismo';
import { mediaSrc } from '../lib/platform';

interface JourneyPreviewState {
  journeyPreview?: {
    id: string;
    title: string;
    description?: string;
    objective?: string;
    image?: string;
    timestamp?: string;
    author: {
      id: string;
      name: string;
      avatar?: string;
    };
  };
}

const localeByLanguage: Record<string, string> = {
  en: 'en-GB',
  pt: 'pt-PT',
  fr: 'fr-FR',
  es: 'es-ES',
  sw: 'sw',
};

export function TurismoJourneyDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const reduceMotion = useReducedMotion();
  const [showShare, setShowShare] = useState(false);

  const preview = (location.state as JourneyPreviewState | null)?.journeyPreview;
  const previewData = useMemo<TurismoJourneyDetailData | undefined>(() => {
    if (!preview || preview.id !== id) return undefined;
    return {
      journey: {
        id: preview.id,
        user_id: preview.author.id,
        title: preview.title,
        description: preview.description,
        objective: preview.objective,
        media_url: preview.image,
        status: 'published',
        created_at: preview.timestamp,
        updated_at: preview.timestamp,
        user_name: preview.author.name,
        user_avatar: preview.author.avatar,
      },
      steps: [],
    };
  }, [id, preview]);

  const queryOptions = turismoJourneyDetailQueryOptions(id || 'missing', user?.id);
  const {
    data,
    error,
    isLoading,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...queryOptions,
    enabled: Boolean(id),
    placeholderData: previewData,
  });

  const journey = data?.journey;
  const steps = data?.steps || [];

  const handleStepsChange = useCallback((nextSteps: typeof steps) => {
    if (!id) return;
    updateCachedTurismoJourneySteps(queryClient, id, user?.id, nextSteps);
  }, [id, queryClient, user?.id]);

  const metrics = useMemo(() => {
    let subSteps = 0;
    const locations = new Set<string>();

    steps.forEach((step) => {
      if (step.location?.trim()) locations.add(step.location.trim());
      const parsed = parseStepDescription(step.description);
      const children = step.turismo_journey_sub_steps?.length
        ? step.turismo_journey_sub_steps
        : parsed.sub_steps;
      subSteps += children.length;
      children.forEach((subStep) => {
        if (subStep.location?.trim()) locations.add(subStep.location.trim());
      });
    });

    return {
      stages: steps.length,
      moments: steps.length + subSteps,
      locations: locations.size,
    };
  }, [steps]);

  const dateLabel = useMemo(() => {
    if (!journey?.updated_at && !journey?.created_at) return '';
    const date = new Date(journey.updated_at || journey.created_at || '');
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(localeByLanguage[language] || 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }, [journey?.created_at, journey?.updated_at, language]);

  const entrance = reduceMotion
    ? { initial: false as const, animate: { opacity: 1 } }
    : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 } };

  if (isLoading && !data) {
    return <JourneyDetailSkeleton />;
  }

  if (!journey) {
    return (
      <div className="ui-page min-h-screen bg-background pb-28">
        <div className="ui-shell ui-shell--wide">
          <PageHeader backTo="/turismo" title={t('interactiveJourney')} />
          <UiEmptyState
            icon={<Route size={26} />}
            title={<span className="text-error">{t('journeyNotFound')}</span>}
            desc={t('journeyNotFoundHint')}
            action={(
              <button type="button" onClick={() => refetch()} className="ui-pill ui-pill--primary ui-pill--keep-label">
                <RefreshCw size={14} /> {t('tryAgain')}
              </button>
            )}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-28">
      <div className="ui-shell ui-shell--wide">
        <PageHeader backTo="/turismo" title={t('interactiveJourney')} />

        <motion.main
          {...entrance}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        >
          {error && data && (
            <UiCard>
              <div className="ui-list-row">
                <span className="ui-list-main">
                  <span className="ui-list-title journey-error">{t('journeyCachedFallback')}</span>
                </span>
                <button type="button" onClick={() => refetch()} className="ui-pill" aria-label={t('refresh')}>
                  <RefreshCw size={14} /> {t('refresh')}
                </button>
              </div>
            </UiCard>
          )}

          {/* The journey: its cover, its name, who made it. */}
          <UiCard>
            <div className="aspect-video bg-surface-2">
              {journey.media_url ? (
                <img
                  src={mediaSrc(journey.media_url)}
                  alt={journey.title}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <Globe2 size={56} className="text-muted-foreground/30" />
                </div>
              )}
            </div>
            <div className="ui-list-row">
              <span className="ui-list-main">
                <span className="ui-list-title settings-name">{journey.title}</span>
                <span className="ui-list-desc">
                  {[isFetching ? t('journeyRefreshing') : t('journeyCached'), dateLabel].filter(Boolean).join(' · ')}
                </span>
              </span>
              {journey.status === 'draft' && <span className="ui-chip ui-chip--sm">{t('draft')}</span>}
            </div>
            <button type="button" className="ui-list-row" onClick={() => navigate(`/profile/${journey.user_id}`)}>
              <span className="settings-avatar"><Avatar src={journey.user_avatar} userId={journey.user_id} className="h-full w-full" /></span>
              <span className="ui-list-main">
                <span className="ui-list-desc">{t('createdByLabel')}</span>
                <span className="ui-list-title">{journey.user_name || t('user')}</span>
              </span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          </UiCard>

          {journey.objective && (
            <>
              <UiSectionLabel>{t('mainGoal')}</UiSectionLabel>
              <UiCard>
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-title">{journey.objective}</span>
                </div>
              </UiCard>
            </>
          )}

          {journey.description && (
            <>
              <UiSectionLabel>{t('journeyDescription')}</UiSectionLabel>
              <UiCard>
                <div className="ui-list-row">
                  <span className="ui-list-main ui-list-title whitespace-pre-wrap">{journey.description}</span>
                </div>
              </UiCard>
            </>
          )}

          <UiSectionLabel>{t('journeyOverview')}</UiSectionLabel>
          <UiCard>
            <div className="ui-list-row">
              <span className="ui-list-main ui-list-title">{t('journeyStages')}</span>
              <span className="ui-list-value">{metrics.stages}</span>
            </div>
            <div className="ui-list-row">
              <span className="ui-list-main ui-list-title">{t('journeyMoments')}</span>
              <span className="ui-list-value">{metrics.moments}</span>
            </div>
            <div className="ui-list-row">
              <span className="ui-list-main ui-list-title">{t('journeyLocations')}</span>
              <span className="ui-list-value">{metrics.locations}</span>
            </div>
          </UiCard>

          <UiCard>
            <button type="button" className="ui-list-row" onClick={() => setShowShare(true)}>
              <Share2 className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('shareJourney')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          </UiCard>

          <UiSectionLabel>{t('journeyMapTitle')}</UiSectionLabel>
          <div className="journey-panel">
            {isPlaceholderData ? (
              <div className="flex flex-col gap-4 p-[14px]">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="mx-auto h-[520px] w-full max-w-4xl" />
              </div>
            ) : steps.length > 0 ? (
              <TurismoJourneyMap
                journey={journey}
                steps={steps}
                isOwner={user?.id === journey.user_id}
                autoStart
                onStepsChange={handleStepsChange}
                onShare={() => setShowShare(true)}
              />
            ) : (
              <UiEmptyState icon={<Route size={26} />} title={t('noStepRegisteredForJourney')} />
            )}
          </div>
          <div className="pt-2">
            <p className="ui-card-hint">{isPlaceholderData ? t('journeyLoadingMap') : t('journeyMapHint')}</p>
          </div>
        </motion.main>
      </div>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {showShare && (
            <JourneyShareModal journey={journey} steps={steps} onClose={() => setShowShare(false)} />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** The page's own shape while it loads: the journey card, the facts, the map. */
function JourneyDetailSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="ui-page min-h-screen bg-background pb-28" aria-busy="true">
      <div className="ui-shell ui-shell--wide">
        <PageHeader backTo="/turismo" title={t('interactiveJourney')} />
        <UiCard>
          <Skeleton className="aspect-video w-full rounded-none" />
          <div className="flex flex-col gap-3 p-[14px]">
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
        </UiCard>
        <UiCard>
          <div className="flex flex-col gap-3 p-[14px]">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </UiCard>
        <Skeleton className="h-[420px] w-full" />
      </div>
    </div>
  );
}
