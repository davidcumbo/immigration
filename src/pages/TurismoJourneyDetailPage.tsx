import React, { useCallback, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CalendarDays,
  Clock3,
  Globe2,
  Layers3,
  MapPin,
  RefreshCw,
  Route,
  Share2,
  Target,
  UserRound,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { JourneyShareModal } from '../components/JourneyShareModal';
import { TurismoJourneyMap } from '../components/TurismoJourneyMap';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import {
  turismoJourneyDetailQueryOptions,
  updateCachedTurismoJourneySteps,
  type TurismoJourneyDetailData,
} from '../lib/turismoJourneyQuery';
import { parseStepDescription, type TurismoJourney } from '../types/turismo';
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
      <div className="mx-auto max-w-3xl px-1 pb-28 pt-4 sm:px-4 md:px-8 md:pt-12">
        <PageHeader
          backTo="/turismo"
          icon={<Route size={25} className="text-accent" />}
          title={t('interactiveJourney')}
        />
        <div className="rounded-sm border border-border bg-surface p-8 text-center">
          <Route size={34} className="mx-auto mb-4 text-muted-foreground" />
          <h1 className="text-lg font-bold text-foreground">{t('journeyNotFound')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('journeyNotFoundHint')}</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="mt-5 inline-flex h-9 items-center gap-2 rounded-sm bg-cta px-4 text-sm font-bold text-cta-foreground transition-colors hover:bg-cta-hover"
          >
            <RefreshCw size={15} /> {t('tryAgain')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ui-page min-h-screen bg-background pb-28">
      <div className="mx-auto max-w-7xl px-1 sm:px-4 md:px-8">
        <PageHeader
          backTo="/turismo"
          icon={<Route size={25} className="text-accent" />}
          title={t('interactiveJourney')}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-6">{t('journeyDetailSubtitle')}</p>

        <main className="space-y-5 pt-4 md:pt-0">
          {error && data && (
            <div className="flex items-center justify-between gap-3 rounded-sm border border-border bg-surface px-4 py-3 text-sm">
              <span className="text-muted-foreground">{t('journeyCachedFallback')}</span>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex h-8 shrink-0 items-center gap-2 rounded-sm border border-border bg-surface-2 px-3 font-bold text-foreground hover:border-accent/40"
              >
                <RefreshCw size={14} /> {t('refresh')}
              </button>
            </div>
          )}

          <motion.article
            {...entrance}
            transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden rounded-sm border border-border bg-surface"
          >
            <div className="grid lg:grid-cols-[minmax(0,1.12fr)_minmax(360px,0.88fr)]">
              <div className="relative min-h-[250px] overflow-hidden border-b border-border bg-surface-2 sm:min-h-[330px] lg:min-h-[420px] lg:border-b-0 lg:border-r">
                {journey.media_url ? (
                  <img
                    src={mediaSrc(journey.media_url)}
                    alt={journey.title}
                    className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.02]"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex h-full min-h-[250px] items-center justify-center">
                    <Globe2 size={72} className="text-muted-foreground/30" />
                  </div>
                )}
                <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-sm border border-white/20 bg-black/70 px-2.5 py-1 text-xs font-bold text-white backdrop-blur-sm">
                  <Route size={13} className="text-accent" /> {t('interactiveJourney')}
                </span>
              </div>

              <div className="flex flex-col p-5 sm:p-7">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                  {journey.status === 'draft' && (
                    <span className="rounded-sm border border-border bg-surface-2 px-2 py-1 text-foreground">{t('draft')}</span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Clock3 size={13} className="text-accent" />
                    {isFetching ? t('journeyRefreshing') : t('journeyCached')}
                  </span>
                  {dateLabel && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays size={13} /> {dateLabel}
                    </span>
                  )}
                </div>

                <h1 className="mt-4 text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">
                  {journey.title}
                </h1>

                {journey.objective && (
                  <div className="mt-5 rounded-sm border border-accent/25 bg-accent/10 p-4">
                    <span className="flex items-center gap-2 text-xs font-bold text-accent">
                      <Target size={14} /> {t('mainGoal')}
                    </span>
                    <p className="mt-2 text-sm font-semibold leading-relaxed text-foreground">{journey.objective}</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigate(`/profile/${journey.user_id}`)}
                  className="mt-5 flex w-full items-center gap-3 rounded-sm border border-border bg-background p-3 text-left transition-colors hover:border-accent/40 hover:bg-surface-2"
                >
                  <Avatar src={journey.user_avatar} className="h-10 w-10 shrink-0 rounded-full" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-muted-foreground">{t('createdByLabel')}</span>
                    <span className="block truncate text-sm font-bold text-foreground">{journey.user_name || t('user')}</span>
                  </span>
                  <UserRound size={17} className="shrink-0 text-accent" />
                </button>

                {journey.description && (
                  <div className="mt-5 border-t border-border pt-5">
                    <h2 className="text-sm font-bold text-foreground">{t('journeyDescription')}</h2>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                      {journey.description}
                    </p>
                  </div>
                )}

                <div className="mt-auto grid grid-cols-3 gap-2 pt-6">
                  <Metric icon={<Route size={16} />} value={metrics.stages} label={t('journeyStages')} />
                  <Metric icon={<Layers3 size={16} />} value={metrics.moments} label={t('journeyMoments')} />
                  <Metric icon={<MapPin size={16} />} value={metrics.locations} label={t('journeyLocations')} />
                </div>

                <button
                  type="button"
                  onClick={() => setShowShare(true)}
                  className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm bg-cta px-4 text-sm font-bold text-cta-foreground transition-colors hover:bg-cta-hover"
                >
                  <Share2 size={16} /> {t('shareJourney')}
                </button>
              </div>
            </div>
          </motion.article>

          <motion.section
            {...entrance}
            transition={{ duration: 0.45, delay: reduceMotion ? 0 : 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden rounded-sm border border-border bg-surface"
          >
            <header className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Route size={18} className="shrink-0 text-accent" />
                  <h2 className="text-base font-bold text-foreground">{t('journeyMapTitle')}</h2>
                </div>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('journeyMapHint')}</p>
              </div>
              <div className="inline-flex items-center gap-2 self-start rounded-sm border border-border bg-background px-3 py-2 text-xs font-semibold text-muted-foreground sm:self-auto">
                <span className="h-2 w-2 rounded-full bg-accent" />
                {isPlaceholderData ? t('journeyLoadingMap') : t('journeyMapReady')}
              </div>
            </header>

            {isPlaceholderData ? (
              <div className="space-y-5 bg-background p-4 sm:p-6">
                <Skeleton className="h-12 w-full rounded-sm" />
                <Skeleton className="mx-auto h-[520px] w-full max-w-4xl rounded-sm" />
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
              <div className="flex min-h-[320px] flex-col items-center justify-center bg-background px-6 text-center">
                <Route size={34} className="mb-3 text-muted-foreground" />
                <p className="text-sm font-semibold text-muted-foreground">{t('noStepRegisteredForJourney')}</p>
              </div>
            )}
          </motion.section>
        </main>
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

function Metric({ icon, value, label }: { icon: React.ReactNode; value: number; label: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-sm border border-border bg-background p-3 text-center">
      <span className="mx-auto flex h-7 w-7 items-center justify-center text-accent">{icon}</span>
      <strong className="mt-1 block text-base font-bold text-foreground">{value}</strong>
      <span className="mt-0.5 block truncate text-xs font-semibold text-muted-foreground">{label}</span>
    </div>
  );
}

function JourneyDetailSkeleton() {
  return (
    <div className="mx-auto min-h-screen max-w-7xl space-y-5 px-4 pb-28 pt-4 sm:px-6 lg:px-8 md:pt-12">
      <Skeleton className="hidden h-20 w-full rounded-sm md:block" />
      <div className="grid overflow-hidden rounded-sm border border-border bg-surface lg:grid-cols-2">
        <Skeleton className="h-[280px] rounded-none sm:h-[360px] lg:h-[440px]" />
        <div className="space-y-4 p-5 sm:p-7">
          <Skeleton className="h-4 w-40 rounded-sm" />
          <Skeleton className="h-9 w-4/5 rounded-sm" />
          <Skeleton className="h-24 w-full rounded-sm" />
          <Skeleton className="h-16 w-full rounded-sm" />
          <div className="grid grid-cols-3 gap-2 pt-5">
            <Skeleton className="h-20 rounded-sm" />
            <Skeleton className="h-20 rounded-sm" />
            <Skeleton className="h-20 rounded-sm" />
          </div>
        </div>
      </div>
      <Skeleton className="h-[560px] w-full rounded-sm" />
    </div>
  );
}
