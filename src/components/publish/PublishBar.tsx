import { useSyncExternalStore } from 'react';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle2, Film, RotateCw, WifiOff, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import {
  getPublishJobs, isActiveJob, subscribePublishJobs,
  type PublishJob, type PublishStatus,
} from '../../lib/publishQueue/store';
import { dismissPublish, retryPublish } from '../../lib/publishQueue/engine';
import { mediaSrc } from '../../lib/platform';
import { openStory } from '../../lib/storyOpen';

const PHASE_KEY: Partial<Record<PublishStatus, string>> = {
  queued: 'shortsPublishQueued',
  optimizing: 'shortsPublishOptimizing',
  uploading: 'shortsPublishUploading',
  waiting_network: 'shortsPublishWaitingNetwork',
  retrying: 'shortsPublishRetrying',
  publishing: 'shortsPublishPublishing',
};

function wordsFor(job: PublishJob, t: (key: string) => string) {
  const live = job.result?.status === 'published';
  if (job.kind === 'story') {
    return {
      running: t('storyPublishTitle'),
      done: t('storyPublishDone'),
      doneDetail: t('storyPublishDoneBody'),
      failedLong: t('storyPublishFailedTitle'),
    };
  }
  return {
    running: t('shortsPublishTitle'),
    done: t(live ? 'shortComposerPublished' : 'shortComposerInReview'),
    doneDetail: job.label ?? t(live ? 'shortComposerPublishedBody' : 'shortComposerInReviewBody'),
    failedLong: t('shortsPublishFailedTitle'),
  };
}

function viewPublished(job: PublishJob, navigate: NavigateFunction) {
  if (job.kind === 'story') {
    if (job.result) openStory(job.result.id, { justPublished: true });
    return;
  }
  navigate(job.result ? `/shorts/${encodeURIComponent(job.result.id)}` : '/shorts');
}

export type PublishBarPlacement = 'home' | 'float';

/**
 * Full-width strip: thumbnail + keep-open copy + visible % + hairline progress.
 * Success clears itself after a few seconds. Failure keeps retry + close until the
 * creator starts another upload (engine dismisses failed cards on enqueue).
 * `home` sits below the Home mode bar with a gap; `float` is the sticky fallback off Home.
 */
export function PublishBar({
  placement,
  permission = 'unsupported',
  onAskNotifications,
}: {
  placement: PublishBarPlacement;
  permission?: NotificationPermission | 'unsupported';
  onAskNotifications?: () => void;
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const jobs = useSyncExternalStore(subscribePublishJobs, getPublishJobs, getPublishJobs);
  if (jobs.length === 0) return null;

  const sorted = [...jobs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);

  // Always ultra-dark liquid glass (surface.css: Shorts upload strip) — not the light/pink
  // card surface. Thumbnail stays post-card 4:5 at the current height (owner 2026-11-30).
  const disc =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 !p-0 text-white transition-colors hover:bg-white/25';

  return (
    <ol
      aria-label={t('publishTrayLabel')}
      data-always-dark=""
      className={cn(
        'ui-liquid ui-liquid--dark ui-liquid--float z-[40] flex w-full flex-col overflow-hidden rounded-[var(--ui-radius)] text-white',
        placement === 'home'
          ? 'relative mt-2 mb-1 lg:mx-auto lg:max-w-[480px]'
          : 'pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.5rem)] sm:inset-x-auto sm:left-3 sm:right-auto sm:w-full sm:max-w-md',
        sorted.some((job) => job.status === 'failed') && 'ui-liquid--alert',
      )}
    >
      {sorted.map((job) => {
        const percent = Math.round(job.progress * 100);
        const running = isActiveJob(job);
        const failed = job.status === 'failed';
        const succeeded = job.status === 'succeeded';
        const offline = job.status === 'waiting_network';
        const words = wordsFor(job, t);
        const phase = t(PHASE_KEY[job.status] ?? 'shortsPublishUploading');
        const keepOpen = t('publishKeepOpenToFinish') || 'Keep the app open to finish posting';
        const line = running
          ? (offline ? phase : keepOpen)
          : succeeded
            ? `${words.done}${words.doneDetail ? ` · ${words.doneDetail}` : ''}`
            : (job.error ?? t(job.errorKey ?? 'shortsPublishErrGeneric'));

        return (
          <li
            key={job.id}
            role={failed ? 'alert' : 'status'}
            data-testid="short-upload-card"
            data-status={job.status}
            className="pointer-events-auto border-b border-white/10 last:border-b-0"
          >
            <div className="flex items-center gap-2.5 px-3 py-2">
              <div className="relative h-10 aspect-[4/5] shrink-0 overflow-hidden rounded-[var(--ui-radius)] bg-black/60">
                {job.thumbnailUrl ? (
                  <>
                    <img
                      src={mediaSrc(job.thumbnailUrl)}
                      alt=""
                      aria-hidden
                      className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover blur-md brightness-75"
                    />
                    <img
                      src={mediaSrc(job.thumbnailUrl)}
                      alt=""
                      className="relative z-[1] h-full w-full object-contain"
                    />
                  </>
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-white/70">
                    <Film size={14} aria-hidden="true" />
                  </span>
                )}
                {succeeded && (
                  <span className="absolute inset-0 z-[2] flex items-center justify-center bg-black/45" aria-hidden="true">
                    <CheckCircle2 size={16} className="text-accent" />
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-start gap-2">
                  <span
                    title={line}
                    className={cn(
                      'flex min-w-0 flex-1 items-start gap-1 text-[13px] font-semibold leading-4',
                      failed ? 'text-error' : 'text-white',
                    )}
                  >
                    {running && offline && <WifiOff size={12} className="mt-0.5 shrink-0" aria-hidden="true" />}
                    {failed && <AlertCircle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />}
                    <span className={cn('min-w-0', !failed && 'truncate')}>{line}</span>
                  </span>
                  {running && (
                    <span className="shrink-0 tabular-nums text-[13px] font-black leading-4 text-white" aria-hidden="true">
                      {percent}%
                    </span>
                  )}
                </div>
                {running && (
                  <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
                    <div
                      className={cn(
                        'h-full rounded-full bg-accent transition-[width] duration-300',
                        offline && 'opacity-40',
                      )}
                      style={{ width: `${Math.max(job.status === 'queued' ? 0 : 3, percent)}%` }}
                    />
                  </div>
                )}
              </div>

              {running && permission === 'default' && onAskNotifications && (
                <button
                  type="button"
                  onClick={onAskNotifications}
                  aria-label={t('shortsPublishNotifyMe')}
                  title={t('shortsPublishNotifyMe')}
                  className={disc}
                >
                  <Bell size={14} />
                </button>
              )}
              {succeeded && job.result && (
                <button
                  type="button"
                  onClick={() => {
                    dismissPublish(job.id);
                    viewPublished(job, navigate);
                  }}
                  className="inline-flex h-7 shrink-0 items-center justify-center rounded-full bg-accent !px-3 !py-0 text-xs !font-black !text-black transition-colors hover:bg-accent-hover"
                >
                  {t('shortsPublishView')}
                </button>
              )}
              {failed && job.canRetry && (
                <button
                  type="button"
                  onClick={() => retryPublish(job.id)}
                  aria-label={t('shortsPublishRetry')}
                  title={t('shortsPublishRetry')}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent !p-0 text-black transition-colors hover:bg-accent-hover"
                >
                  <RotateCw size={14} strokeWidth={2.75} />
                </button>
              )}
              {failed && (
                <button
                  type="button"
                  onClick={() => dismissPublish(job.id)}
                  aria-label={t('shortsPublishDiscard')}
                  title={t('shortsPublishDiscard')}
                  className={disc}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
