import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useRealtimeKitClient } from '@cloudflare/realtimekit-react';
import type { LeaveRoomState } from '@cloudflare/realtimekit-react';
import { RtkMeeting, provideRtkDesignSystem } from '@cloudflare/realtimekit-react-ui';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { localeTag } from '../lib/i18n/language';
import { useScrollLock } from '../lib/scrollLock';
import { useGoBack } from '../hooks/useGoBack';
import { mentoringApi, type MentoringJoinFailureReason, type MentoringJoinResult } from '../lib/socialApi';
import {
  clampTimer, deviceErrorClearedBy, forgetJoin, formatSessionTime, isInAppBrowser, leaveSchedule, mapDeviceError, nextJoinAttempt,
  noteServerClock, recallJoin, rememberJoin, serverNow, type DeviceErrorKey, type JoinRetryReason, type StoredJoin,
} from '../lib/mentoring';
import { applyRtkTheme } from '../components/mentoring/rtkTheme';
import { CallShellSpinner } from '../components/ui/RouteShell';
import { cn } from '../lib/utils';

/**
 * The video session (/session/:bookingId) — the ONE file that imports the RealtimeKit SDK, so the
 * SDK is this route's own lazy chunk and nothing else downloads it.
 *
 * What happens on open: the page locks the document's scroll, asks the Worker for the caller's
 * participant token (POST /api/mentoring/join) and, side by side, asks the browser for the camera
 * and microphone, so the permission prompt is up while the Worker answers. A token answer is
 * kept in memory for this tab and this account (lib/mentoring.ts): leaving and opening the call
 * again before `leaveAt` costs no request. Every other answer is a screen of its own — "opens
 * at", retried by itself at the opening moment with a floor, a backoff and a cap so a wrong
 * device clock cannot drain the join limiter; "preparing", retried after the Worker's Retry-After
 * up to ten times; ended, not approved, unavailable, off, signed out, locked, rate limited, no
 * network — each with Back. Device and permission trouble is drawn OUTSIDE the kit, in the error
 * red, and never stops the call: the person joins muted and may switch the camera on once the
 * browser allows it.
 *
 * Every timer here reads the server-corrected clock (`serverNow`, learnt from the `now` every
 * answer carries); the database decides who gets in (worker/mentoring/api.ts). At `leaveAt` (the
 * end plus fifteen minutes) the page leaves the meeting by itself, with a notice five minutes
 * before — never within thirty seconds of a fresh "ready", which the server, not the device,
 * decided. A dropped socket is the SDK's to mend (the call stays on screen with a line); only a
 * socket the SDK gave up on becomes a screen with Retry, which re-initialises with the
 * remembered token.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Meeting = NonNullable<ReturnType<typeof useRealtimeKitClient>[0]>;
type MediaKind = 'audio' | 'video' | 'screenshare';

type Stage =
  | { kind: 'loading' }
  | { kind: 'preparing' }
  | { kind: 'tooEarly'; joinOpensAt: string | null }
  | { kind: 'ready'; join: StoredJoin; readyAt: number }
  | { kind: 'message'; textKey: string; retry: boolean; seconds?: number; joinOpensAt?: string | null };

interface DeviceProbe {
  audio: boolean;
  video: boolean;
  errorKey: DeviceErrorKey | null;
}

const NO_DEVICE_NAMES = new Set(['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError']);
const DENIED_NAMES = new Set(['NotAllowedError', 'PermissionDeniedError']);
const errorName = (err: unknown): string => (err && typeof err === 'object' && typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '');

/**
 * Asks for the camera and microphone and releases them at once: the prompt happens now, in
 * parallel with the join request, and the SDK finds the permission already given. No camera, or
 * a camera the person blocked while the microphone is allowed, is a call with the microphone
 * alone; anything else is reported and the call starts muted rather than not at all.
 */
async function probeDevices(): Promise<DeviceProbe> {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!media || typeof media.getUserMedia !== 'function') {
    return { audio: false, video: false, errorKey: mapDeviceError(null, { secureContext: typeof window !== 'undefined' ? window.isSecureContext : undefined }) };
  }
  const release = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());
  try {
    release(await media.getUserMedia({ audio: true, video: true }));
    return { audio: true, video: true, errorKey: null };
  } catch (err) {
    const name = errorName(err);
    if (NO_DEVICE_NAMES.has(name) || DENIED_NAMES.has(name)) {
      try {
        release(await media.getUserMedia({ audio: true }));
        return { audio: true, video: false, errorKey: NO_DEVICE_NAMES.has(name) ? 'mentoringErrNoCamera' : 'mentoringErrCameraBlocked' };
      } catch (audioErr) {
        return { audio: false, video: false, errorKey: mapDeviceError(audioErr, { secureContext: window.isSecureContext }) };
      }
    }
    return { audio: false, video: false, errorKey: mapDeviceError(err, { secureContext: window.isSecureContext }) };
  }
}

/** The answers that are a sentence and Back, nothing else. */
const PLAIN_MESSAGES: Partial<Record<MentoringJoinResult['kind'], string>> = {
  ended: 'mentoringEndedMessage',
  notApproved: 'mentoringNotApproved',
  unavailable: 'mentoringUnavailable',
  off: 'mentoringOff',
};

/** A refusal with a reason: what it says, and whether asking again can change it. */
const FAILURE_MESSAGES: Record<MentoringJoinFailureReason, { key: string; retry: boolean }> = {
  unauthorized: { key: 'mentoringSignedOut', retry: false },
  locked: { key: 'mentoringLocked', retry: false },
  rateLimited: { key: 'mentoringRateLimited', retry: true },
  invalid: { key: 'mentoringUnavailable', retry: false },
  server: { key: 'mentoringNetworkError', retry: true },
  network: { key: 'mentoringNetworkError', retry: true },
};

/** After the automatic retries of one reason run out: what the stop says, with Retry. */
const STALLED_MESSAGES: Record<JoinRetryReason, string> = {
  tooEarly: 'mentoringTooEarlyStalled',
  preparing: 'mentoringPreparingFailed',
};

export function MentoringCallPage() {
  const { bookingId: rawBookingId } = useParams<{ bookingId: string }>();
  const bookingId = (rawBookingId ?? '').toLowerCase();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { t, language } = useLanguage();
  const goBack = useGoBack('/dashboard', { replace: true });
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  // The document never scrolls behind a full-screen call; the counted lock releases on unmount.
  useScrollLock(true, 'mentoring-call');

  const hostRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const [deviceError, setDeviceError] = useState<DeviceErrorKey | null>(null);
  const [mediaDefaults, setMediaDefaults] = useState({ audio: true, video: true });
  const [endsSoon, setEndsSoon] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  // Bumped by Retry so the SDK is initialised again even when the remembered token is the same string.
  const [initNonce, setInitNonce] = useState(0);
  const inApp = useMemo(() => (typeof navigator !== 'undefined' ? isInAppBrowser(navigator.userAgent) : false), []);

  const [, initMeeting] = useRealtimeKitClient();
  // The client an init resolved for THIS mounted page. The hook's own state is not used: it keeps
  // a client the socket died on, and would hand one to a page that was left before the init ended.
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const meetingRef = useRef<Meeting | null>(null);
  meetingRef.current = meeting;
  const mountedRef = useRef(false);
  const leavingRef = useRef(false);
  const cancelledRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Automatic retries made in a row, per reason; a different answer resets the other. */
  const attemptsRef = useRef<Record<JoinRetryReason, number>>({ tooEarly: 0, preparing: 0 });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The kit paints the preset's theme on <html>; the platform's tokens on this element win inside it.
  useLayoutEffect(() => {
    if (hostRef.current) applyRtkTheme(hostRef.current, provideRtkDesignSystem);
  }, []);

  const clearRetry = () => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const applyResult = useCallback((result: MentoringJoinResult, retry: () => void) => {
    noteServerClock(result.serverNow);
    if (result.kind !== 'tooEarly') attemptsRef.current.tooEarly = 0;
    if (result.kind !== 'preparing') attemptsRef.current.preparing = 0;
    if (result.kind === 'ready') {
      const join: StoredJoin = {
        authToken: result.authToken, role: result.role, startsAt: result.startsAt, endsAt: result.endsAt, leaveAt: result.leaveAt, meetingId: result.meetingId,
      };
      rememberJoin(userId, bookingId, join);
      setStage({ kind: 'ready', join, readyAt: serverNow() });
      return;
    }
    const plan = nextJoinAttempt(result, attemptsRef.current[result.kind === 'tooEarly' ? 'tooEarly' : 'preparing']);
    if (plan) {
      if (plan.delayMs === null) {
        setStage({ kind: 'message', textKey: STALLED_MESSAGES[plan.reason], retry: true, joinOpensAt: result.kind === 'tooEarly' ? result.joinOpensAt : null });
        return;
      }
      attemptsRef.current[plan.reason] += 1;
      setStage(result.kind === 'tooEarly' ? { kind: 'tooEarly', joinOpensAt: result.joinOpensAt } : { kind: 'preparing' });
      retryTimerRef.current = setTimeout(retry, clampTimer(plan.delayMs));
      return;
    }
    if (result.kind === 'error') {
      const failure = FAILURE_MESSAGES[result.reason];
      setStage({
        kind: 'message',
        textKey: failure.key,
        retry: failure.retry,
        seconds: result.reason === 'rateLimited' ? result.retryAfterSeconds ?? 60 : undefined,
      });
      return;
    }
    setStage({ kind: 'message', textKey: PLAIN_MESSAGES[result.kind] ?? 'mentoringUnavailable', retry: false });
  }, [bookingId, userId]);

  /** The ticket, and on the first pass the devices too; a retry re-reads the ticket alone. */
  const resolve = useCallback(async (probe: boolean): Promise<void> => {
    clearRetry();
    if (!UUID_RE.test(bookingId)) {
      setStage({ kind: 'message', textKey: 'mentoringUnavailable', retry: false });
      return;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setDeviceError('mentoringErrInsecure');
      setStage({ kind: 'message', textKey: 'mentoringErrInsecure', retry: false });
      return;
    }
    setStage({ kind: 'loading' });
    const remembered = recallJoin(userId, bookingId);
    const [devices, result] = await Promise.all([
      probe ? probeDevices() : Promise.resolve<DeviceProbe | null>(null),
      remembered ? Promise.resolve<MentoringJoinResult>({ kind: 'ready', ...remembered }) : mentoringApi.join(bookingId),
    ]);
    if (cancelledRef.current) return;
    if (devices) {
      setDeviceError(devices.errorKey);
      setMediaDefaults({ audio: devices.audio, video: devices.video });
    }
    applyResult(result, () => { void resolve(false); });
  }, [bookingId, userId, applyResult]);

  useEffect(() => {
    cancelledRef.current = false;
    attemptsRef.current = { tooEarly: 0, preparing: 0 };
    void resolve(true);
    return () => {
      cancelledRef.current = true;
      clearRetry();
    };
  }, [resolve]);

  // The SDK client, once the token is in hand. The hook ignores a second call while one runs
  // (it answers undefined; the running one's client still arrives through its own promise).
  const authToken = stage.kind === 'ready' ? stage.join.authToken : null;
  useEffect(() => {
    if (!authToken) return;
    initMeeting({ authToken, defaults: { audio: mediaDefaults.audio, video: mediaDefaults.video } })
      .then((client) => {
        if (!client) return;
        if (!mountedRef.current) {
          // The page was left during the init: the client holds live camera and microphone tracks.
          void client.leave().catch(() => undefined);
          return;
        }
        setMeeting(client);
      })
      .catch(() => {
        // The room refused the token (a meeting set INACTIVE, a retired participant): asking again
        // with the same one is pointless, so Retry fetches a new ticket.
        forgetJoin(userId, bookingId);
        if (mountedRef.current) setStage({ kind: 'message', textKey: 'mentoringJoinFailed', retry: true });
      });
    // mediaDefaults are read once, with the token: toggling them later is the kit's job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, initMeeting, initNonce]);

  const leaveCall = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    clearRetry();
    const current = meetingRef.current;
    if (current) void current.leave().catch(() => undefined);
    goBackRef.current();
  }, []);

  // The kit's own Leave button, the other party ending it, a kick: back to where the person was.
  // A dropped socket stays on screen while the SDK reconnects; one it gave up on is a screen with
  // Retry, re-initialised with the remembered token. Device trouble the kit meets is shown
  // outside it, and cleared the moment the kit is granted the device.
  useEffect(() => {
    if (!meeting) return;
    const self = meeting.self;
    const onLeft = ({ state }: { state: LeaveRoomState }) => {
      // Hops between connected meetings and stage exits are not this feature's events.
      if (state === 'connected-meeting' || state === 'stageLeft') return;
      if (state === 'disconnected') {
        setReconnecting(true);
        return;
      }
      if (state === 'failed') {
        // This client is dead: off the page (RtkMeeting unmounts), out of the room without hearing
        // its own 'left', and the person decides when to try again.
        self.removeListener('roomLeft', onLeft);
        setMeeting(null);
        setReconnecting(false);
        void meeting.leave().catch(() => undefined);
        setStage({ kind: 'message', textKey: 'mentoringNetworkError', retry: true });
        return;
      }
      // Kicked, ended, rejected: the token is spent — the next open asks the Worker. 'left' is the
      // kit's own Leave button, and the token stays good for coming back before leaveAt.
      if (state !== 'left') forgetJoin(userId, bookingId);
      leaveCall();
    };
    const onJoined = ({ reconnected }: { reconnected: boolean }) => {
      if (reconnected) setReconnecting(false);
    };
    const onMediaError = ({ message, kind }: { message: string; kind: MediaKind }) => {
      // Cancelling the screen-share picker is a choice, not a blocked device.
      if (kind === 'screenshare') return;
      setDeviceError(mapDeviceError(message, { secureContext: window.isSecureContext }));
    };
    const onMediaUpdate = ({ message, kind }: { message: string; kind: MediaKind }) => {
      if (message !== 'ACCEPTED') return;
      setDeviceError((current) => (current && deviceErrorClearedBy(current, kind) ? null : current));
    };
    self.on('roomLeft', onLeft);
    self.on('roomJoined', onJoined);
    self.on('mediaPermissionError', onMediaError);
    self.on('mediaPermissionUpdate', onMediaUpdate);
    return () => {
      self.removeListener('roomLeft', onLeft);
      self.removeListener('roomJoined', onJoined);
      self.removeListener('mediaPermissionError', onMediaError);
      self.removeListener('mediaPermissionUpdate', onMediaUpdate);
    };
  }, [meeting, leaveCall, userId, bookingId]);

  // Out by itself at leaveAt, with the notice five minutes before — by the server's clock, and
  // never within thirty seconds of the answer that let the person in.
  const leaveAtIso = stage.kind === 'ready' ? stage.join.leaveAt : null;
  const readyAt = stage.kind === 'ready' ? stage.readyAt : 0;
  useEffect(() => {
    if (!leaveAtIso) return;
    const schedule = leaveSchedule(leaveAtIso, readyAt);
    if (!schedule) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (schedule.warnInMs > 0) timers.push(setTimeout(() => setEndsSoon(true), clampTimer(schedule.warnInMs)));
    else setEndsSoon(true);
    timers.push(setTimeout(() => {
      // The window is over for this token too; coming back asks the Worker, which answers 410.
      forgetJoin(userId, bookingId);
      leaveCall();
    }, clampTimer(schedule.leaveInMs)));
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [leaveAtIso, readyAt, leaveCall, userId, bookingId]);

  // Closing the tab's route by any other path (Back, a link): the meeting is left, never kept open behind the app.
  useEffect(() => () => {
    const current = meetingRef.current;
    if (current && !leavingRef.current) void current.leave().catch(() => undefined);
  }, []);

  const locale = localeTag(language);
  const opensText = (iso: string | null | undefined) => (iso ? formatSessionTime(iso, locale) : '—');

  // The lobby's line: a wait (with the ring) or an answer (without it).
  const waiting = stage.kind !== 'message';
  let waitText: string;
  if (stage.kind === 'preparing') waitText = t('mentoringPreparing');
  else if (stage.kind === 'tooEarly') waitText = t('mentoringTooEarly').replace('{time}', opensText(stage.joinOpensAt));
  else if (stage.kind === 'message') waitText = t(stage.textKey).replace('{seconds}', String(stage.seconds ?? '')).replace('{time}', opensText(stage.joinOpensAt));
  else waitText = t('mentoringConnecting');

  // `data-liquid="dark"` is surface.css's rule for a host that stays dark in the light theme too:
  // it re-points --color-error at the red made for dark backgrounds, so text-error / border-error
  // inside read right without naming a colour.
  return (
    <div
      ref={hostRef}
      data-liquid="dark"
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-black text-white"
      style={{ height: '100dvh', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {deviceError && (
        <div role="alert" className="mx-4 mt-3 shrink-0 rounded-[14px] border border-error px-4 py-3 text-xs font-semibold text-error">
          <p>{t(deviceError)}</p>
          {inApp && <p className="mt-1">{t('mentoringErrInAppBrowser')}</p>}
        </div>
      )}
      {reconnecting && stage.kind === 'ready' && (
        <p role="status" className="mx-4 mt-3 shrink-0 text-center text-xs font-semibold text-[#9A9CA3]">
          {t('mentoringReconnecting')}
        </p>
      )}
      {endsSoon && stage.kind === 'ready' && (
        <p className="mx-4 mt-3 shrink-0 border-b border-error pb-2 text-center text-xs font-semibold text-error">
          {t('mentoringEndsSoon')}
        </p>
      )}

      {stage.kind === 'ready' && meeting ? (
        <div className="min-h-0 w-full flex-1">
          <RtkMeeting meeting={meeting} mode="fill" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
          {waiting && <CallShellSpinner />}
          <p className={cn('max-w-sm text-sm font-semibold', waiting ? 'text-[#9A9CA3]' : 'text-white')}>{waitText}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {stage.kind === 'message' && stage.retry && (
              <button
                type="button"
                onClick={() => {
                  attemptsRef.current = { tooEarly: 0, preparing: 0 };
                  setInitNonce((nonce) => nonce + 1);
                  void resolve(false);
                }}
                className="inline-flex h-[38px] items-center justify-center rounded-full bg-[#1d9bf0] px-[18px] text-[13px] font-bold text-black transition-colors hover:bg-[#1a8cd8] active:scale-95"
              >
                {t('mentoringRetry')}
              </button>
            )}
            <button
              type="button"
              onClick={leaveCall}
              className="inline-flex h-[38px] items-center justify-center gap-2 rounded-full border border-[#34353A] bg-[#131315] px-[18px] text-[13px] font-semibold text-white transition-colors hover:bg-[#272729] active:scale-95"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              {t('back')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default MentoringCallPage;
