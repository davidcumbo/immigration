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
import { Compass } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { PathActions } from '../components/paths/PathActions';
import { usePathDetail, useSetPathState } from '../hooks/usePaths';
import { useLanguage } from '../lib/LanguageContext';
import { youtubeIdOf, youtubeThumbnail, type VideoWatchState } from '../lib/youtube';
import { recordPathSignal } from '../lib/paths/signals';
import type { PathStage } from '../lib/paths/types';
import { mediaSrc } from '../lib/platform';

function StageRow({ stage }: { stage: PathStage }) {
  const { t, language } = useLanguage();
  const title = language === 'en' ? stage.title_en : stage.title_pt;

  return (
    <div className="py-4">
      <div className="flex items-center gap-2 mb-3">
        {/*
          Visited is DERIVED from what the viewer actually watched, not a stored step
          counter — which is what keeps this a map of a subject rather than a checklist.
        */}
        <span
          aria-hidden="true"
          className={stage.visited ? 'text-accent text-sm' : 'text-muted-foreground text-sm'}
        >
          {stage.visited ? '●' : '○'}
        </span>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </div>

      {stage.videos.length === 0 ? (
        <p className="text-xs font-bold text-muted-foreground ml-5">
          {t('pathsStageEmpty') || 'Ainda sem vídeos sobre este tema.'}
        </p>
      ) : (
        <div className="ml-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {stage.videos.map((video) => {
            const id = youtubeIdOf(video.youtube_url);
            const watchState: VideoWatchState | undefined = video.youtube_url
              ? { video: { youtubeUrl: video.youtube_url, title: video.title, autoplay: true } }
              : undefined;
            return (
              <Link
                key={video.id}
                to={`/post/${video.id}`}
                state={watchState}
                onClick={() =>
                  recordPathSignal({ type: 'related_click', postId: video.id }, 'path_view')
                }
                className="group"
              >
                <div className="aspect-video bg-surface-2 rounded-sm overflow-hidden border border-border mb-2">
                  {id && (
                    <img
                      src={mediaSrc(youtubeThumbnail(id, 'mq'))}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <p className="text-sm font-semibold text-foreground line-clamp-2 group-hover:text-accent transition-colors">
                  {video.title?.trim() || t('pathsUntitledVideo') || 'Vídeo'}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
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
        <div className="max-w-3xl mx-auto px-4 pt-20 pb-20">
          <Skeleton className="h-8 w-64 mb-6" />
          <div className="bg-surface border border-border rounded-sm p-8 space-y-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      </div>
    );
  }

  if (!detail?.found || !path) {
    return (
      <div className="ui-page min-h-screen bg-background text-foreground">
        <div className="max-w-3xl mx-auto px-4 pt-20 pb-20">
          <PageHeader
            icon={<Compass className="text-accent shrink-0" size={28} />}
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
      <div className="max-w-3xl mx-auto px-4 pt-20 pb-20">
        <PageHeader
          icon={<Compass className="text-accent shrink-0" size={28} />}
          title={title}
          backTo="/"
        />
        <p className="text-sm font-semibold text-muted-foreground mb-1">
          {t('pathsBasedOnActivity') || 'Com base na tua atividade recente'}
        </p>

        {description && (
          <p className="text-sm font-semibold text-muted-foreground leading-relaxed mb-8">
            {description}
          </p>
        )}

        <section>
          <h2 className="text-sm font-semibold text-foreground mb-1">
            {t('pathsExplore') || 'Explorar'}
          </h2>
          <div className="bg-surface border border-border rounded-sm divide-y divide-border px-4">
            {(detail.stages ?? []).map((stage) => (
              <StageRow key={stage.id} stage={stage} />
            ))}
          </div>
        </section>

        <PathActions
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
        <div className="mt-8 pt-6 border-t border-border">
          <button
            type="button"
            onClick={() => {
              recordPathSignal({ type: 'path_dismiss', pathId: path.id }, 'path_view');
              setState.mutate({ pathId: path.id, status: 'dismissed' });
            }}
            disabled={setState.isPending}
            className="text-xs font-bold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
          >
            {t('pathsNotRelevant') || 'Não é relevante'}
          </button>
        </div>
      </div>
    </div>
  );
}
