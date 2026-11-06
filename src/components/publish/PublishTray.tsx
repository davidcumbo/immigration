import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate, type NavigateFunction } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle2, Film, Loader2, RotateCw, WifiOff, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import {
  getPublishJobs, isActiveJob, subscribePublishJobs,
  type PublishJob, type PublishStatus,
} from '../../lib/publishQueue/store';
import {
  cancelPublish, dismissPublish, restorePublishJobs, retryPublish,
} from '../../lib/publishQueue/engine';
import { mediaSrc } from '../../lib/platform';
import { requestNotificationPermission } from '../../lib/permissionAsk';
import { openStory } from '../../lib/storyOpen';

/** How long a success stays on screen once the creator can actually see it. */
const SUCCESS_VISIBLE_MS = 12_000;

const PHASE_KEY: Partial<Record<PublishStatus, string>> = {
  queued: 'shortsPublishQueued',
  optimizing: 'shortsPublishOptimizing',
  uploading: 'shortsPublishUploading',
  waiting_network: 'shortsPublishWaitingNetwork',
  retrying: 'shortsPublishRetrying',
  publishing: 'shortsPublishPublishing',
};

/** On the glass: the blue pill (black, heavy lettering — AGENTS.md) and the flat liquid discs. */
const SMALL_PRIMARY = 'inline-flex h-7 shrink-0 items-center justify-center rounded-full bg-[#1d9bf0] !px-3 !py-0 text-xs !font-black !text-black transition-colors hover:bg-[#1a8cd8]';
const DISC = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 !p-0 text-white transition-colors hover:bg-white/25';

/** The words for a job, by what is being published. */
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

/**
 * Shows what a finished job published. A story opens in the story viewer, over the screen the
 * creator is on — no page in between (components/StoryOpenHost.tsx); a Short opens its page.
 */
function viewPublished(job: PublishJob, navigate: NavigateFunction) {
  if (job.kind === 'story') {
    if (job.result) openStory(job.result.id, { justPublished: true });
    return;
  }
  navigate(job.result ? `/shorts/${encodeURIComponent(job.result.id)}` : '/shorts');
}

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

/**
 * The Shorts and stories being published, wherever the creator is in the app — the strip the camera
 * apps show at the top of the feed: the video's frame, what is happening, how far along.
 * When it ends it says so, and how: live, in review, or why it failed with a way to try
 * again. If the app is in the background at that moment and the creator has allowed it, the
 * device's own notification says the same.
 *
 * While a job runs the tray also keeps the screen awake (a phone that locks suspends the
 * page) and asks before the tab is closed. Neither is load-bearing: the queue resumes after
 * a suspension and the outbox after a reload; they only make both less likely.
 */
export default function PublishTray({ userId, restore }: { userId: string; restore: boolean }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const jobs = useSyncExternalStore(subscribePublishJobs, getPublishJobs, getPublishJobs);
  const active = jobs.some(isActiveJob);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (notificationsSupported() ? Notification.permission : 'unsupported'),
  );

  // Whatever a previous visit left in the outbox, for this account.
  useEffect(() => {
    if (restore) void restorePublishJobs(userId);
  }, [restore, userId]);

  // Closing the tab mid-upload asks first. (The outbox would resume it next time — but only
  // next time.)
  useEffect(() => {
    if (!active) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active]);

  // Keep the screen on while sending: a phone that locks suspends the page and the upload
  // with it. The lock is dropped by the browser whenever the page is hidden, so it is taken
  // again each time the creator comes back.
  useEffect(() => {
    if (!active) return undefined;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (!nav.wakeLock) return undefined;
    let lock: { release: () => Promise<void> } | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        const next = await nav.wakeLock!.request('screen');
        if (stopped) void next.release().catch(() => undefined);
        else lock = next;
      } catch {
        // Battery saver, an iframe, an older browser: the upload simply runs without it.
      }
    };
    const onVisibility = () => { void acquire(); };
    void acquire();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);

  // The outcome, told by the device itself when the app is not on screen.
  const seen = useRef(new Map<string, PublishStatus>());
  useEffect(() => {
    for (const job of jobs) {
      const before = seen.current.get(job.id);
      seen.current.set(job.id, job.status);
      if (!before || before === job.status) continue;
      if (job.status !== 'succeeded' && job.status !== 'failed') continue;
      if (document.visibilityState === 'visible' || permission !== 'granted') continue;
      const words = wordsFor(job, t);
      const title = job.status === 'succeeded' ? words.done : words.failedLong;
      const body = job.status === 'succeeded'
        ? words.doneDetail
        : (job.error ?? t(job.errorKey ?? 'shortsPublishErrGeneric'));
      const options: NotificationOptions = { body, tag: `publish-${job.id}`, icon: mediaSrc('/icons/icon-192.png') };
      try {
        const notification = new Notification(title, options);
        notification.onclick = () => {
          window.focus();
          if (job.status === 'succeeded') viewPublished(job, navigate);
          notification.close();
        };
      } catch {
        // Android only shows notifications through the service worker.
        void navigator.serviceWorker?.ready.then((registration) => registration.showNotification(title, options)).catch(() => undefined);
      }
    }
  }, [jobs, permission, navigate, t]);

  // A success clears itself — but only after the creator has had it on screen for a while,
  // so one that finished in the background is still there when they come back.
  const timers = useRef(new Map<string, number>());
  useEffect(() => {
    const schedule = () => {
      if (document.visibilityState !== 'visible') return;
      for (const job of getPublishJobs()) {
        if (job.status !== 'succeeded' || timers.current.has(job.id)) continue;
        timers.current.set(job.id, window.setTimeout(() => {
          timers.current.delete(job.id);
          dismissPublish(job.id);
        }, SUCCESS_VISIBLE_MS));
      }
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => document.removeEventListener('visibilitychange', schedule);
  }, [jobs]);
  useEffect(() => () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current.clear();
  }, []);

  if (jobs.length === 0) return null;

  const askForNotifications = () => {
    if (!notificationsSupported()) return;
    void requestNotificationPermission().then(setPermission).catch(() => undefined);
  };

  const card = (job: PublishJob) => {
    const percent = Math.round(job.progress * 100);
    const running = isActiveJob(job);
    const failed = job.status === 'failed';
    const succeeded = job.status === 'succeeded';
    const offline = job.status === 'waiting_network';
    const words = wordsFor(job, t);
    const title = succeeded ? words.done : failed ? t('shortsPublishFailedShort') : words.running;
    const phase = t(PHASE_KEY[job.status] ?? 'shortsPublishUploading');
    const detail = running
      ? [phase, !offline && job.status !== 'queued' ? `${percent}%` : null, t('shortsPublishKeepUsingShort')].filter(Boolean).join(' · ')
      : succeeded
        ? words.doneDetail
        : (job.error ?? t(job.errorKey ?? 'shortsPublishErrGeneric'));

    return (
      <li
        key={job.id}
        role={failed ? 'alert' : 'status'}
        className={cn(
          'ui-liquid ui-liquid--dark ui-liquid--float pointer-events-auto overflow-hidden rounded-[18px] text-white',
          failed && 'ui-liquid--alert',
        )}
        data-testid="short-upload-card"
        data-status={job.status}
      >
        <div className="flex items-center gap-2.5 p-1.5 pr-2">
          <div className="relative h-10 w-[30px] shrink-0 overflow-hidden rounded-[10px] bg-black/60">
            {job.thumbnailUrl
              ? <img src={mediaSrc(job.thumbnailUrl)} alt="" className="h-full w-full object-cover" />
              : <span className="flex h-full w-full items-center justify-center text-white/70"><Film size={14} aria-hidden="true" /></span>}
            {succeeded && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45" aria-hidden="true">
                <CheckCircle2 size={16} className="text-[#1d9bf0]" />
              </span>
            )}
          </div>

          {/* Two lines, no paragraph: the app's <p> carries a bottom margin this strip has no room for. */}
          <div className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-bold leading-[18px]">{title}</span>
            <span
              title={detail}
              className={cn(
                'flex min-w-0 gap-1 text-xs font-semibold leading-4',
                failed ? 'items-start text-error' : 'items-center text-white/80',
              )}
            >
              {running && (offline
                ? <WifiOff size={12} className="shrink-0" aria-hidden="true" />
                : <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden="true" />)}
              {failed && <AlertCircle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />}
              <span className={cn('min-w-0 tabular-nums', !failed && 'truncate')}>{detail}</span>
            </span>
          </div>

          {running && permission === 'default' && (
            <button type="button" onClick={askForNotifications} aria-label={t('shortsPublishNotifyMe')} title={t('shortsPublishNotifyMe')} className={DISC}>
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
              className={SMALL_PRIMARY}
            >
              {t('shortsPublishView')}
            </button>
          )}
          {failed && job.canRetry && (
            <button type="button" onClick={() => retryPublish(job.id)} aria-label={t('shortsPublishRetry')} title={t('shortsPublishRetry')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1d9bf0] !p-0 text-black transition-colors hover:bg-[#1a8cd8]">
              <RotateCw size={14} strokeWidth={2.75} />
            </button>
          )}
          {running ? (
            <button
              type="button"
              onClick={() => { if (window.confirm(t('shortComposerCancelConfirm'))) cancelPublish(job.id); }}
              aria-label={t('shortComposerCancelUpload')}
              title={t('shortComposerCancelUpload')}
              className={DISC}
            >
              <X size={14} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => dismissPublish(job.id)}
              aria-label={failed ? t('shortsPublishDiscard') : t('close')}
              title={failed ? t('shortsPublishDiscard') : t('close')}
              className={DISC}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {running && (
          // A hairline along the foot of the glass, inside its rounded corners.
          <div className="absolute inset-x-3 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/15" aria-hidden="true">
            <div
              className={cn('h-full rounded-full bg-[#1d9bf0] transition-[width] duration-300', offline && 'opacity-40')}
              style={{ width: `${Math.max(job.status === 'queued' ? 0 : 3, percent)}%` }}
            />
          </div>
        )}
      </li>
    );
  };

  return (
    <ol
      aria-label={t('publishTrayLabel')}
      className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[150] flex flex-col gap-1.5 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:top-auto sm:w-[340px]"
    >
      {[...jobs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3).map(card)}
    </ol>
  );
}
