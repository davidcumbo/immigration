import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { localeTag } from '../lib/i18n/language';
import { useGoBack } from '../hooks/useGoBack';
import { mentoringApi, type MentoringJoinFailureReason, type MentoringJoinResult } from '../lib/socialApi';
import {
  clampTimer, formatSessionTime, mapDeviceError, nextJoinAttempt, noteServerClock, recallJoin, rememberJoin, serverNow, useMentoringUpcoming,
  type DeviceErrorKey, type JoinRetryReason, type StoredJoin,
} from '../lib/mentoring';
import { clearCallEnd, getCallState, startCall, useCallState } from '../lib/activeCall';
import { CallFooter, CallFrame, FrameAction } from '../components/mentoring/call/CallFrame';
import { formatHours } from '../components/mentoring/call/callLayout';
import { loadCallRuntime } from '../components/mentoring/call/loadCallRuntime';
import { useStoryBox } from '../components/story/useStoryBox';
import { CallShellSpinner } from '../components/ui/RouteShell';
import { requestUserMedia } from '../lib/permissionAsk';

/**
 * The video session's page (/session/:bookingId). It resolves the ticket and hands the call over;
 * the call itself is drawn by the host above every route (lib/activeCall.ts), so this page holds
 * no SDK — its chunk is small, and the Join button has it warm before the tap.
 *
 * On open, side by side: the ticket (POST /api/mentoring/join, or the answer this tab already
 * holds), the camera and microphone check (skipped when both are already allowed — a phone that
 * opens its camera twice loses half a second), and the call's own chunk. Ready: the call starts
 * at once, full screen in the story frame this page already shows — no lobby, no second button.
 * Coming back to the page of a call already on (from the minimised window) hands over at once.
 *
 * Every other answer is the lobby, in the same frame: "opens at" and "being prepared" wait by
 * themselves, and so do the join limit, a server fault and a lost network (lib/mentoring.ts
 * nextJoinAttempt — the owner: "a sessão nunca pode falhar"); ended, not approved, unavailable,
 * off, signed out and locked are final, with Back. A call that fails on this page offers Retry.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DeviceProbe {
  audio: boolean;
  video: boolean;
  errorKey: DeviceErrorKey | null;
}

const NO_DEVICE_NAMES = new Set(['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError']);
const DENIED_NAMES = new Set(['NotAllowedError', 'PermissionDeniedError']);
const errorName = (err: unknown): string => (err && typeof err === 'object' && typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '');

/** Both devices already allowed (Permissions API): the SDK opens them itself, nothing to ask first. */
async function devicesAlreadyAllowed(): Promise<boolean> {
  try {
    if (!navigator.permissions?.query) return false;
    const [camera, microphone] = await Promise.all([
      navigator.permissions.query({ name: 'camera' }),
      navigator.permissions.query({ name: 'microphone' }),
    ]);
    return camera.state === 'granted' && microphone.state === 'granted';
  } catch {
    // Firefox cannot be asked about cameras: the check runs.
    return false;
  }
}

/**
 * Asks for the camera and microphone and releases them at once, so the permission prompt is up
 * while the Worker answers. No camera, or a camera the person blocked while the microphone is
 * allowed, is a call with the microphone alone; anything else is reported, and the call starts
 * muted rather than not at all.
 */
async function probeDevices(): Promise<DeviceProbe> {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!media || typeof media.getUserMedia !== 'function') {
    return { audio: false, video: false, errorKey: mapDeviceError(null, { secureContext: typeof window !== 'undefined' ? window.isSecureContext : undefined }) };
  }
  if (await devicesAlreadyAllowed()) return { audio: true, video: true, errorKey: null };
  const release = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop());
  try {
    release(await requestUserMedia({ audio: true, video: true }));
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

type Stage =
  | { kind: 'loading' }
  | { kind: 'waiting'; reason: JoinRetryReason; joinOpensAt: string | null; seconds: number | null }
  | { kind: 'handedOver' }
  | { kind: 'message'; textKey: string; joinOpensAt?: string | null };

/** The answers that are a sentence and Back, nothing else. */
const PLAIN_MESSAGES: Partial<Record<MentoringJoinResult['kind'], string>> = {
  ended: 'mentoringEndedMessage',
  notApproved: 'mentoringNotApproved',
  unavailable: 'mentoringUnavailable',
  off: 'mentoringOff',
};

/** The refusals a moment cannot change. */
const FINAL_FAILURES: Partial<Record<MentoringJoinFailureReason, string>> = {
  unauthorized: 'mentoringSignedOut',
  locked: 'mentoringLocked',
  invalid: 'mentoringUnavailable',
};

const NO_ATTEMPTS: Record<JoinRetryReason, number> = { tooEarly: 0, preparing: 0, retry: 0 };

export function MentoringCallPage() {
  const { bookingId: rawBookingId } = useParams<{ bookingId: string }>();
  const bookingId = (rawBookingId ?? '').toLowerCase();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const { t, language } = useLanguage();
  const goBack = useGoBack('/dashboard', { replace: true });
  const box = useStoryBox();
  const { byBooking } = useMentoringUpcoming();
  const upcoming = byBooking.get(bookingId);
  const callState = useCallState();
  const live = callState.call?.bookingId === bookingId && callState.call.userId === userId;
  const failedHere = callState.lastEnd?.bookingId === bookingId && callState.lastEnd.reason === 'failed';

  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Automatic retries made in a row, per reason; a different answer resets the others. */
  const attemptsRef = useRef<Record<JoinRetryReason, number>>({ ...NO_ATTEMPTS });
  const devicesRef = useRef<DeviceProbe | null>(null);
  const cancelledRef = useRef(false);

  const clearRetry = () => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const applyResult = useCallback((result: MentoringJoinResult, retry: () => void) => {
    noteServerClock(result.serverNow);
    if (result.kind === 'ready') {
      attemptsRef.current = { ...NO_ATTEMPTS };
      // The booked time is over: the call would hang up as it starts. The room stays open a while
      // past the end for a dropped connection's sake, not for a session to begin.
      if (serverNow() >= Date.parse(result.endsAt)) {
        setStage({ kind: 'message', textKey: 'mentoringEndedMessage' });
        return;
      }
      const join: StoredJoin = {
        authToken: result.authToken, role: result.role, startsAt: result.startsAt, endsAt: result.endsAt, leaveAt: result.leaveAt, meetingId: result.meetingId,
        serviceTitle: result.serviceTitle, counterpartName: result.counterpartName, counterpartAvatarUrl: result.counterpartAvatarUrl,
      };
      rememberJoin(userId, bookingId, join);
      const devices = devicesRef.current ?? { audio: true, video: true, errorKey: null };
      startCall({ bookingId, userId, join, media: { audio: devices.audio, video: devices.video }, deviceError: devices.errorKey, readyAt: serverNow() });
      setStage({ kind: 'handedOver' });
      return;
    }
    const plan = nextJoinAttempt(result, attemptsRef.current[result.kind === 'tooEarly' ? 'tooEarly' : result.kind === 'preparing' ? 'preparing' : 'retry']);
    if (plan) {
      for (const reason of Object.keys(NO_ATTEMPTS) as JoinRetryReason[]) if (reason !== plan.reason) attemptsRef.current[reason] = 0;
      if (plan.delayMs === null) {
        setStage({ kind: 'message', textKey: 'mentoringTooEarlyStalled', joinOpensAt: result.kind === 'tooEarly' ? result.joinOpensAt : null });
        return;
      }
      attemptsRef.current[plan.reason] += 1;
      setStage({
        kind: 'waiting',
        reason: plan.reason,
        joinOpensAt: result.kind === 'tooEarly' ? result.joinOpensAt : null,
        seconds: result.kind === 'error' && result.reason === 'rateLimited' ? Math.ceil(plan.delayMs / 1000) : null,
      });
      retryTimerRef.current = setTimeout(retry, clampTimer(plan.delayMs));
      return;
    }
    const textKey = result.kind === 'error' ? FINAL_FAILURES[result.reason] : PLAIN_MESSAGES[result.kind];
    setStage({ kind: 'message', textKey: textKey ?? 'mentoringUnavailable' });
  }, [bookingId, userId]);

  /** The ticket, and on the first pass the devices too; a retry re-reads the ticket alone. */
  const resolve = useCallback(async (probe: boolean): Promise<void> => {
    clearRetry();
    if (!UUID_RE.test(bookingId)) {
      setStage({ kind: 'message', textKey: 'mentoringUnavailable' });
      return;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setStage({ kind: 'message', textKey: 'mentoringErrInsecure' });
      return;
    }
    const remembered = recallJoin(userId, bookingId);
    const [devices, result] = await Promise.all([
      probe ? probeDevices() : Promise.resolve(null),
      remembered ? Promise.resolve<MentoringJoinResult>({ kind: 'ready', ...remembered }) : mentoringApi.join(bookingId),
    ]);
    if (cancelledRef.current) return;
    if (devices) devicesRef.current = devices;
    applyResult(result, () => { void resolve(false); });
  }, [bookingId, userId, applyResult]);

  // On open: the call's chunk fetched alongside, and the ticket resolved — unless this booking's
  // call is already on (back from the minimised window), which is simply shown again.
  useEffect(() => {
    void loadCallRuntime().catch(() => undefined);
    cancelledRef.current = false;
    attemptsRef.current = { ...NO_ATTEMPTS };
    const current = getCallState().call;
    if (current?.bookingId === bookingId && current.userId === userId) {
      setStage({ kind: 'handedOver' });
    } else {
      // A fresh open tries again, whatever ended the last call of this booking.
      clearCallEnd(bookingId);
      void resolve(true);
    }
    return () => {
      cancelledRef.current = true;
      clearRetry();
    };
  }, [resolve, bookingId, userId]);

  // The call is on screen above this page: nothing to draw under it.
  if (live && callState.shown) return null;

  const retryNow = () => {
    clearCallEnd(bookingId);
    attemptsRef.current = { ...NO_ATTEMPTS };
    setStage({ kind: 'loading' });
    void resolve(false);
  };

  const locale = localeTag(language);
  const opensText = (iso: string | null | undefined) => (iso ? formatSessionTime(iso, locale) : '—');

  let waiting = true;
  let text: string;
  let canRetry = false;
  if (failedHere) {
    waiting = false;
    canRetry = true;
    text = t('mentoringJoinFailed');
  } else if (stage.kind === 'waiting') {
    if (stage.reason === 'tooEarly') text = t('mentoringTooEarly').replace('{time}', opensText(stage.joinOpensAt));
    else if (stage.reason === 'preparing') text = t('mentoringPreparing');
    else if (stage.seconds !== null) text = t('mentoringRetryingIn').replace('{seconds}', String(stage.seconds));
    else text = t('mentoringRetrying');
  } else if (stage.kind === 'message') {
    waiting = false;
    text = t(stage.textKey).replace('{time}', opensText(stage.joinOpensAt));
  } else {
    text = t('mentoringConnecting');
  }

  return (
    <CallFrame
      box={box}
      label={t('mentoringSessionTitle')}
      startsAt={upcoming?.startsAt}
      endsAt={upcoming?.endsAt}
      name={upcoming?.counterpartName || t('mentoringSessionTitle')}
      actions={(
        <FrameAction label={t('back')} onClick={goBack}>
          <X size={20} />
        </FrameAction>
      )}
      media={(
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-6 text-center">
          {waiting && <CallShellSpinner />}
          <p className={waiting ? 'max-w-sm text-sm font-semibold text-white/60' : 'max-w-sm text-sm font-semibold text-white'}>{text}</p>
          {!waiting && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canRetry && (
                <button type="button" onClick={retryNow} className="ui-pill ui-pill--primary ui-pill--keep-label">
                  {t('mentoringRetry')}
                </button>
              )}
              <button type="button" onClick={goBack} className="ui-pill ui-pill--keep-label">
                {t('back')}
              </button>
            </div>
          )}
        </div>
      )}
      footer={<CallFooter title={t('mentoringSessionTitle')} detail={upcoming ? formatHours(upcoming.startsAt, upcoming.endsAt, locale) : ''} />}
    />
  );
}

export default MentoringCallPage;
