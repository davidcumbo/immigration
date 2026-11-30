import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import {
  getPublishJobs, isActiveJob, subscribePublishJobs,
  type PublishJob, type PublishStatus,
} from '../../lib/publishQueue/store';
import {
  dismissPublish, restorePublishJobs,
} from '../../lib/publishQueue/engine';
import { mediaSrc } from '../../lib/platform';
import { requestNotificationPermission } from '../../lib/permissionAsk';
import { openStory } from '../../lib/storyOpen';
import { PublishBar } from './PublishBar';

/** How long a success stays on screen once the creator can actually see it (no close button). */
const SUCCESS_VISIBLE_MS = 4_000;

function wordsFor(job: PublishJob, t: (key: string) => string) {
  const live = job.result?.status === 'published';
  if (job.kind === 'story') {
    return {
      done: t('storyPublishDone'),
      doneDetail: t('storyPublishDoneBody'),
      failedLong: t('storyPublishFailedTitle'),
    };
  }
  return {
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

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

/**
 * Side effects for the publish queue (restore, wake lock, notifications, auto-dismiss)
 * plus the progress strip off Home. On `/`, Feed mounts `PublishBar` under the stories
 * band so uploads are not a floating modal.
 */
export default function PublishTray({ userId, restore }: { userId: string; restore: boolean }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const onHome = location.pathname === '/';
  const jobs = useSyncExternalStore(subscribePublishJobs, getPublishJobs, getPublishJobs);
  const active = jobs.some(isActiveJob);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    () => (notificationsSupported() ? Notification.permission : 'unsupported'),
  );

  useEffect(() => {
    if (restore) void restorePublishJobs(userId);
  }, [restore, userId]);

  useEffect(() => {
    if (!active) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active]);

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
        // Battery saver / older browser: upload continues without a wake lock.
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
        void navigator.serviceWorker?.ready.then((registration) => registration.showNotification(title, options)).catch(() => undefined);
      }
    }
  }, [jobs, permission, navigate, t]);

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
  // Home draws the bar under the mode bar (Feed.tsx). Effects still run here.
  if (onHome) return null;

  return (
    <PublishBar
      placement="float"
      permission={permission}
      onAskNotifications={() => {
        if (!notificationsSupported()) return;
        void requestNotificationPermission().then(setPermission).catch(() => undefined);
      }}
    />
  );
}
