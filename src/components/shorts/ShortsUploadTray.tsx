import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bell, CheckCircle2, Film, Loader2, WifiOff, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import {
  getShortPublishJobs, isActiveJob, subscribeShortPublishJobs,
  type ShortPublishJob, type ShortPublishStatus,
} from '../../lib/shortsPublish/store';
import {
  cancelShortPublish, dismissShortPublish, restoreShortPublishJobs, retryShortPublish,
} from '../../lib/shortsPublish/queue';

/** How long a success stays on screen once the creator can actually see it. */
const SUCCESS_VISIBLE_MS = 12_000;

const PHASE_KEY: Partial<Record<ShortPublishStatus, string>> = {
  queued: 'shortsPublishQueued',
  optimizing: 'shortsPublishOptimizing',
  uploading: 'shortsPublishUploading',
  waiting_network: 'shortsPublishWaitingNetwork',
  retrying: 'shortsPublishRetrying',
  publishing: 'shortsPublishPublishing',
};

const SMALL_PRIMARY = 'inline-flex h-8 items-center justify-center rounded-full bg-[#1d9bf0] !px-3.5 !py-0 text-xs !font-black !text-black transition-colors hover:bg-[#1a8cd8]';
const SMALL_SECONDARY = 'inline-flex h-8 items-center justify-center rounded-full border border-border bg-surface-2 !px-3.5 !py-0 text-xs font-bold text-foreground transition-colors hover:border-muted-foreground';
const ICON_BUTTON = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full !p-0 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground';

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

/**
 * The Shorts being published, wherever the creator is in the app — the strip the camera
 * apps show at the top of the feed: the video's frame, what is happening, how far along.
 * When it ends it says so, and how: live, in review, or why it failed with a way to try
 * again. If the app is in the background at that moment and the creator has allowed it, the
 * device's own notification says the same.
 *
 * While a job runs the tray also keeps the screen awake (a phone that locks suspends the
 * page) and asks before the tab is closed. Neither is load-bearing: the queue resumes after
 * a suspension and the outbox after a reload; they only make both less likely.
 */
export default function ShortsUploadTray({ userId, restore }: { userId: string; restore: boolean }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const jobs = useSyncExternalStore(subscribeShortPublishJobs, getShortPublishJobs, getShortPublishJobs);
  const active = jobs.some(isActiveJob);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (notificationsSupported() ? Notification.permission : 'unsupported'),
  );

  // Whatever a previous visit left in the outbox, for this account.
  useEffect(() => {
    if (restore) void restoreShortPublishJobs(userId);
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
  const seen = useRef(new Map<string, ShortPublishStatus>());
  useEffect(() => {
    for (const job of jobs) {
      const before = seen.current.get(job.id);
      seen.current.set(job.id, job.status);
      if (!before || before === job.status) continue;
      if (job.status !== 'succeeded' && job.status !== 'failed') continue;
      if (document.visibilityState === 'visible' || permission !== 'granted') continue;
      const title = job.status === 'succeeded'
        ? t(job.result?.status === 'published' ? 'shortComposerPublished' : 'shortComposerInReview')
        : t('shortsPublishFailedTitle');
      const body = job.status === 'succeeded'
        ? (job.pageName ?? '')
        : (job.error ?? t(job.errorKey ?? 'shortsPublishErrGeneric'));
      const options: NotificationOptions = { body, tag: `short-publish-${job.id}`, icon: '/icons/icon-192.png' };
      try {
        const notification = new Notification(title, options);
        notification.onclick = () => {
          window.focus();
          if (job.status === 'succeeded' && job.result) navigate(`/shorts/${encodeURIComponent(job.result.shortId)}`);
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
      for (const job of getShortPublishJobs()) {
        if (job.status !== 'succeeded' || timers.current.has(job.id)) continue;
        timers.current.set(job.id, window.setTimeout(() => {
          timers.current.delete(job.id);
          dismissShortPublish(job.id);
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
    void Notification.requestPermission().then(setPermission).catch(() => undefined);
  };

  const card = (job: ShortPublishJob) => {
    const percent = Math.round(job.progress * 100);
    const running = isActiveJob(job);
    const failed = job.status === 'failed';
    const succeeded = job.status === 'succeeded';
    const offline = job.status === 'waiting_network';
    const title = succeeded
      ? t(job.result?.status === 'published' ? 'shortComposerPublished' : 'shortComposerInReview')
      : failed ? t('shortsPublishFailedTitle') : t('shortsPublishTitle');

    return (
      <li
        key={job.id}
        role={failed ? 'alert' : 'status'}
        className="pointer-events-auto overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-[0_10px_30px_rgba(0,0,0,0.45)]"
        data-testid="short-upload-card"
        data-status={job.status}
      >
        <div className="flex items-start gap-3 p-3">
          <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-black">
            {job.thumbnailUrl
              ? <img src={job.thumbnailUrl} alt="" className="h-full w-full object-cover" />
              : <span className="flex h-full w-full items-center justify-center text-white/70"><Film size={16} aria-hidden="true" /></span>}
            {succeeded && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45" aria-hidden="true">
                <CheckCircle2 size={20} className="text-[#1d9bf0]" />
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold">{title}</p>
            {running && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                {offline
                  ? <WifiOff size={13} className="shrink-0" aria-hidden="true" />
                  : <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />}
                <span className="min-w-0">
                  {t(PHASE_KEY[job.status] ?? 'shortsPublishUploading')}
                  {!offline && job.status !== 'queued' && <span className="tabular-nums"> · {percent}%</span>}
                </span>
              </p>
            )}
            {running && <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">{t('shortsPublishKeepUsing')}</p>}
            {succeeded && (
              <p className="mt-0.5 truncate text-xs font-semibold text-muted-foreground">
                {job.pageName ?? t(job.result?.status === 'published' ? 'shortComposerPublishedBody' : 'shortComposerInReviewBody')}
              </p>
            )}
            {failed && (
              <p className="mt-0.5 flex items-start gap-1.5 text-xs font-semibold text-error">
                <AlertCircle size={13} className="mt-px shrink-0" aria-hidden="true" />
                <span>{job.error ?? t(job.errorKey ?? 'shortsPublishErrGeneric')}</span>
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {running && permission === 'default' && (
              <button type="button" onClick={askForNotifications} aria-label={t('shortsPublishNotifyMe')} title={t('shortsPublishNotifyMe')} className={ICON_BUTTON}>
                <Bell size={16} />
              </button>
            )}
            {succeeded && job.result && (
              <button
                type="button"
                onClick={() => {
                  dismissShortPublish(job.id);
                  navigate(`/shorts/${encodeURIComponent(job.result!.shortId)}`);
                }}
                className={SMALL_PRIMARY}
              >
                {t('shortsPublishView')}
              </button>
            )}
            {running ? (
              <button
                type="button"
                onClick={() => { if (window.confirm(t('shortComposerCancelConfirm'))) cancelShortPublish(job.id); }}
                aria-label={t('shortComposerCancelUpload')}
                title={t('shortComposerCancelUpload')}
                className={ICON_BUTTON}
              >
                <X size={16} />
              </button>
            ) : !failed && (
              <button type="button" onClick={() => dismissShortPublish(job.id)} aria-label={t('close')} className={ICON_BUTTON}>
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {failed && (
          <div className="flex justify-end gap-2 px-3 pb-3">
            <button type="button" onClick={() => dismissShortPublish(job.id)} className={SMALL_SECONDARY}>
              {t('shortsPublishDiscard')}
            </button>
            {job.canRetry && (
              <button type="button" onClick={() => retryShortPublish(job.id)} className={SMALL_PRIMARY}>
                {t('shortsPublishRetry')}
              </button>
            )}
          </div>
        )}

        {running && (
          <div className="h-1 bg-surface-2" aria-hidden="true">
            <div
              className={cn('h-full bg-[#1d9bf0] transition-[width] duration-300', offline && 'opacity-40')}
              style={{ width: `${Math.max(job.status === 'queued' ? 0 : 3, percent)}%` }}
            />
          </div>
        )}
      </li>
    );
  };

  return (
    <ol
      aria-label={t('shortsPublishTitle')}
      className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[150] flex flex-col gap-2 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:top-auto sm:w-[380px]"
    >
      {[...jobs].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3).map(card)}
    </ol>
  );
}
