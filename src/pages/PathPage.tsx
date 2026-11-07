/**
 * The Path view — discovery organised around one objective.
 *
 * A Path is NOT a playlist (§5). The stages below are TOPIC groupings, and the videos
 * inside each one are resolved fresh by `paths_detail` on every read, ranked for this
 * viewer. Two people on "Working in Portugal" genuinely see different content, and the
 * page never implies a fixed, numbered sequence anyone must complete.
 */

import { useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Check, ChevronRight } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { UiBar } from '../components/ui/Surface';
import { PathActions } from '../components/paths/PathActions';
import { usePathDetail, useSetPathState } from '../hooks/usePaths';
import { useLanguage } from '../lib/LanguageContext';
import { externalVideoIdOf, externalVideoStill, type VideoWatchState } from '../lib/externalVideo';
import { recordPathSignal } from '../lib/paths/signals';
import type { PathStage } from '../lib/paths/types';
import '../components/ui/listRows.css';
import './contentPages.css';
import { mediaSrc } from '../lib/platform';

/** One stage: its topic as a group heading, then the videos that answer it for this viewer, as rows in its card. */
function StageCard({ stage }: { stage: PathStage }) {
  const { t, language } = useLanguage();
  const title = language === 'en' ? stage.title_en : stage.title_pt;

  return (
    <section aria-labelledby={`path-stage-${stage.id}`}>
      <div className="ui-list-heading-row">
        <h2 id={`path-stage-${stage.id}`} className="ui-list-heading">{title}</h2>
        {/*
          Visited is DERIVED from what the viewer actually watched, not a stored step
          counter — which is what keeps this a map of a subject rather than a checklist.
        */}
        {stage.visited && <Check size={18} className="content-visited" aria-hidden="true" />}
      </div>
      <nav className="ui-card" aria-labelledby={`path-stage-${stage.id}`}>
      {stage.videos.length === 0 ? (
        <div className="ui-list-row">
          <p className="ui-list-desc">{t('pathsStageEmpty') || 'Ainda sem vídeos sobre este tema.'}</p>
        </div>
      ) : (
        stage.videos.map((video) => {
          const id = externalVideoIdOf(video.youtube_url);
          const watchState: VideoWatchState | undefined = video.youtube_url
            ? { video: { videoUrl: video.youtube_url, title: video.title, autoplay: true } }
            : undefined;
          return (
            <Link
              key={video.id}
              to={`/post/${video.id}`}
              state={watchState}
              onClick={() =>
                recordPathSignal({ type: 'related_click', postId: video.id }, 'path_view')
              }
              className="ui-list-row"
            >
              <span className="content-thumb">
                {id && (
                  <img
                    src={mediaSrc(externalVideoStill(id, 'mq'))}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                )}
              </span>
              <span className="ui-list-main">
                <span className="ui-list-title content-clamp-2">{video.title?.trim() || t('pathsUntitledVideo') || 'Vídeo'}</span>
              </span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </Link>
          );
        })
      )}
      </nav>
    </section>
  );
}

export function PathPage() {
  const { slug } = useParams();
  const { t, language } = useLanguage();
  const { detail, isLoading } = usePathDetail(slug);
  const setState = useSetPathState();
  const openedRef = useRef(false);

  const path = detail?.path;

  // Opening a Path is an explicit choice, so it is promoted to 'active' — which outranks
  // inference from then on and survives any later decay of the underlying score.
  useEffect(() => {
    if (!path || openedRef.current) return;
    openedRef.current = true;
    recordPathSignal({ type: 'path_open', pathId: path.id }, 'path_view');
    if (detail?.state?.status !== 'active') {
      setState.mutate({ pathId: path.id, status: 'active' });
    }
    // setState is a stable mutation object; re-running on it would re-fire the signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path?.id, detail?.state?.status]);

  if (isLoading) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="ui-shell settings-shell" aria-busy="true">
          <UiBar />
          <Skeleton className="mb-3.5 h-4 w-2/3" />
          <div className="ui-card">
            {[0, 1, 2].map((row) => (
              <div key={row} className="ui-list-row content-skeleton-row" aria-hidden="true">
                <Skeleton className="h-[54px] w-24 shrink-0" />
                <div className="ui-list-main">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!detail?.found || !path) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="ui-shell settings-shell">
          <PageHeader
            showOnMobile
            title={t('pathsNotFound') || 'Path não encontrado'}
            backTo="/"
          />
        </div>
      </div>
    );
  }

  const title = language === 'en' ? path.title_en : path.title_pt;
  const description = language === 'en' ? path.description_en : path.description_pt;

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell pb-16">
        <PageHeader showOnMobile title={title} backTo="/" />
        <div className="ui-list-page content-page">
          <p className="content-intro">
            {t('pathsBasedOnActivity') || 'Com base na tua atividade recente'}
            {description && <><br />{description}</>}
          </p>

          {(detail.stages ?? []).map((stage) => (
            <StageCard key={stage.id} stage={stage} />
          ))}

          <PathActions
            layout="list"
            pathId={path.id}
            type={path.type}
            context={{
              country: path.destination_country,
              city: path.destination_city,
              industry: path.industry,
            }}
          />

          {/*
            User control stays available from inside the Path itself, not only from the
            compact indicator — someone who opened it and decided it is wrong should not
            have to hunt for the way out (§11).
          */}
          <div className="ui-card">
            <button
              type="button"
              onClick={() => {
                recordPathSignal({ type: 'path_dismiss', pathId: path.id }, 'path_view');
                setState.mutate({ pathId: path.id, status: 'dismissed' });
              }}
              disabled={setState.isPending}
              className="ui-list-row disabled:opacity-50"
            >
              <span className="ui-list-main"><span className="ui-list-title">{t('pathsNotRelevant') || 'Não é relevante'}</span></span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
