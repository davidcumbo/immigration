import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import RealtimeKitClient from '@cloudflare/realtimekit';
import type { LeaveRoomState } from '@cloudflare/realtimekit';
import { useAuth } from '../../../lib/AuthContext';
import { useLanguage } from '../../../lib/LanguageContext';
import { useToast } from '../../../lib/ToastContext';
import { localeTag } from '../../../lib/i18n/language';
import { callPath, endCall, markCallShown, type ActiveCall, type CallEndReason } from '../../../lib/activeCall';
import {
  clampTimer, deviceErrorClearedBy, forgetJoin, isInAppBrowser, leaveSchedule, mapDeviceError, serverNow, useMentoringUpcoming,
  type DeviceErrorKey,
} from '../../../lib/mentoring';
import { useGoBack } from '../../../hooks/useGoBack';
import { fetchBookingById } from '../../../lib/bookings';
import { closeBookingAfterSession, pingMentoringPresence } from '../../../lib/serviceBookingPayments';
import { Avatar } from '../../Avatar';
import { useStoryBox } from '../../story/useStoryBox';
import { CallMini } from './CallMini';
import { CallStage } from './CallStage';
import { MentoringSessionCloseModal } from './MentoringSessionCloseModal';
import { ParticipantVideo } from './CallVideo';
import { formatClock, formatHours } from './callLayout';
import type { Meeting } from './callTypes';
import { useMeetingSnapshot } from './useMeetingSnapshot';
import { useRemoteAudio } from './useRemoteAudio';

type MediaKind = 'audio' | 'video' | 'screenshare';
type InitOptions = Parameters<typeof RealtimeKitClient.init>[0];

/**
 * The SDK refuses a second Client.init while one runs ("Unsupported concurrent calls on method:
 * Client.init" — measured: React's development double mount, or a call restarted while the last
 * init is still on its way, failed the call). Every init waits for the one before it to settle.
 */
let initQueue: Promise<unknown> = Promise.resolve();
function initMeeting(options: InitOptions): Promise<Meeting> {
  const next = initQueue.then(() => RealtimeKitClient.init(options));
  initQueue = next.catch(() => undefined);
  return next;
}

/**
 * The call itself — the ONE module that imports the RealtimeKit SDK's code, so the SDK is this
 * lazy chunk's alone (components/mentoring/call/loadCallRuntime.ts; the Join button warms it).
 *
 * Mounted by ActiveCallHost for the call in lib/activeCall.ts, above every route. It starts at
 * once with the ticket the session page got — no lobby, no second button (the owner: "logo que
 * o usuário clicar em entrar na sessão, a sessão deve abrir já") — joins the room at the booked
 * start, counting down until then, and draws the call full screen on its session page
 * (CallStage) or as the floating call window anywhere else (CallMini). Leaving the page
 * minimises; only End, the booked end (with a notice five minutes before), the other side
 * ending it, a sign-out or a failure ends the call.
 *
 * A failure (the room refusing the token, a socket the SDK gave up on, the chunk failing to
 * load in the host) ends the call as 'failed': on its page the person gets Retry, minimised a
 * toast. A dropped socket is the SDK's to mend while the call stays on screen with a notice.
 */
export function CallRuntime({ call }: { call: ActiveCall }) {
  const { t, language } = useLanguage();
  const { profile } = useAuth();
  const { addToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack('/dashboard', { replace: true });
  const box = useStoryBox();
  const { byBooking } = useMentoringUpcoming();

  const onCallPage = location.pathname.toLowerCase() === callPath(call.bookingId).toLowerCase();
  // The view a tap asked for, ahead of the route: React Router holds a navigation until the page
  // it leads to has loaded (measured: the full call stayed up seconds after Minimise on a cold
  // page), so Minimise and the floating window's tap switch the view at once, and the route
  // catches up. Cleared as soon as it does.
  const [requestedView, setRequestedView] = useState<'stage' | 'mini' | null>(null);
  useEffect(() => {
    setRequestedView(null);
  }, [location.pathname]);
  const showStage = requestedView ? requestedView === 'stage' : onCallPage;
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [deviceError, setDeviceError] = useState<DeviceErrorKey | null>(call.deviceError);
  const [endsSoon, setEndsSoon] = useState(false);
  const [closeModal, setCloseModal] = useState<{ presenceOk: boolean; businessId: string } | null>(null);
  const meetingRef = useRef<Meeting | null>(null);
  const endedRef = useRef(false);
  const onCallPageRef = useRef(onCallPage);
  onCallPageRef.current = onCallPage;
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  const isMentor = call.join.role === 'mentor';

  /**
   * The one way out: the room left once, a spent token forgotten, the call ended with its reason,
   * and — unless it failed, which its page answers with Retry — off the call's page.
   */
  const finish = useCallback((reason: CallEndReason) => {
    if (endedRef.current) return;
    endedRef.current = true;
    const current = meetingRef.current;
    meetingRef.current = null;
    if (current) void current.leave().catch(() => undefined);
    // Removed or out of time: the token is spent, the next open asks the Worker. End and a
    // failure keep it: coming back before leaveAt joins without a request.
    if (reason === 'removed' || reason === 'timeUp') forgetJoin(call.userId, call.bookingId);
    if (reason === 'timeUp' && call.join.role === 'client') {
      // Keep ActiveCallHost mounted so the close modal can render; endCall runs when it dismisses.
      void Promise.all([
        closeBookingAfterSession(call.bookingId),
        fetchBookingById(call.bookingId),
      ])
        .then(([outcome, booking]) => {
          setCloseModal({
            presenceOk: outcome.presence_ok === true
              || outcome.path === 'await_client_confirm'
              || outcome.path === 'free_completed',
            businessId: booking?.business.id ?? '',
          });
        })
        .catch(() => {
          void fetchBookingById(call.bookingId).then((booking) => {
            setCloseModal({ presenceOk: false, businessId: booking?.business.id ?? '' });
          });
        });
      return;
    }
    if (reason === 'failed') {
      if (!onCallPageRef.current) addToast(t('mentoringCallDropped'), 'error');
    } else if (onCallPageRef.current) {
      goBackRef.current();
    }
    endCall(call.bookingId, reason);
  }, [call, addToast, t]);
  const finishRef = useRef(finish);
  finishRef.current = finish;

  // Specialist heartbeat while the scheduled window is open (even if the call is minimised).
  useEffect(() => {
    if (!isMentor) return undefined;
    const tick = () => {
      const now = serverNow();
      if (now < Date.parse(call.join.startsAt) || now > Date.parse(call.join.endsAt)) return;
      void pingMentoringPresence(call.bookingId).catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [isMentor, call.bookingId, call.join.startsAt, call.join.endsAt]);

  // Warn the specialist before closing the tab while the session window is still running.
  useEffect(() => {
    if (!isMentor) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (serverNow() >= Date.parse(call.join.endsAt)) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isMentor, call.join.endsAt]);

  // The SDK starts at once with the ticket, so the camera is on and the room a step away. The SDK
  // asks for the devices the page's check allowed.
  useEffect(() => {
    let cancelled = false;
    initMeeting({ authToken: call.join.authToken, defaults: { audio: call.media.audio, video: call.media.video } })
      .then((client) => {
        if (cancelled) {
          void client.leave().catch(() => undefined);
          return;
        }
        meetingRef.current = client;
        setMeeting(client);
      })
      .catch(() => {
        if (cancelled) return;
        // The room refused the token (an ended meeting, a retired participant): asking again with
        // it is pointless, so the next attempt fetches a new ticket.
        forgetJoin(call.userId, call.bookingId);
        finishRef.current('failed');
      });
    return () => {
      cancelled = true;
      const current = meetingRef.current;
      meetingRef.current = null;
      if (current) void current.leave().catch(() => undefined);
    };
  }, [call]);

  // Nobody is in the room before the start (the owner: "mesmo entrando, a sessão só começa logo
  // que bater o tempo"): the card counts down over this device's camera, and the room is joined
  // the moment the time comes — by the server's clock.
  const [beforeStart, setBeforeStart] = useState(() => Date.parse(call.join.startsAt) > serverNow());
  useEffect(() => {
    const untilStart = Date.parse(call.join.startsAt) - serverNow();
    setBeforeStart(untilStart > 0);
    if (!(untilStart > 0)) return undefined;
    const timer = setTimeout(() => setBeforeStart(false), clampTimer(untilStart));
    return () => clearTimeout(timer);
  }, [call]);

  useEffect(() => {
    if (!meeting || beforeStart) return undefined;
    let current = true;
    meeting.join().catch(() => {
      if (current) finishRef.current('failed');
    });
    return () => {
      current = false;
    };
  }, [meeting, beforeStart]);

  // The room's own news: a dropped socket (stay, with a notice), a dead one (failed), the other
  // side ending it (removed); device trouble shown in red, cleared when the device is granted.
  useEffect(() => {
    if (!meeting) return undefined;
    const self = meeting.self;
    const onLeft = ({ state }: { state: LeaveRoomState }) => {
      // Hops between connected meetings and stage exits are not this feature's events; 'left' is this device's own leave.
      if (state === 'connected-meeting' || state === 'stageLeft' || state === 'left') return;
      if (state === 'disconnected') {
        setReconnecting(true);
        return;
      }
      finishRef.current(state === 'failed' ? 'failed' : 'removed');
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
  }, [meeting]);

  // Hung up by itself when the booked time ends (the owner: "quando o tempo da consultoria
  // terminar, deve desligar automaticamente"), with the notice five minutes before — by the
  // server's clock, and never within thirty seconds of the answer that let the person in.
  useEffect(() => {
    const schedule = leaveSchedule(call.join.endsAt, call.readyAt);
    if (!schedule) return undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (schedule.warnInMs > 0) timers.push(setTimeout(() => setEndsSoon(true), clampTimer(schedule.warnInMs)));
    else setEndsSoon(true);
    timers.push(setTimeout(() => finishRef.current('timeUp'), clampTimer(schedule.leaveInMs)));
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [call]);

  // From the first paint on, the session page stops drawing its lobby under the call.
  useLayoutEffect(() => {
    markCallShown(call.bookingId);
  }, [call.bookingId]);

  const snapshot = useMeetingSnapshot(meeting);
  const audio = useRemoteAudio(meeting);

  const upcoming = byBooking.get(call.bookingId);
  const name = call.join.counterpartName || upcoming?.counterpartName || snapshot.remote?.name || t('mentoringSessionTitle');
  const avatarUrl = call.join.counterpartAvatarUrl;
  const selfName = typeof profile?.full_name === 'string' ? profile.full_name : '';
  const selfAvatarUrl = typeof profile?.avatar_url === 'string' ? profile.avatar_url : null;

  const expand = useCallback(() => {
    setRequestedView('stage');
    navigate(callPath(call.bookingId));
  }, [navigate, call.bookingId]);
  const minimize = useCallback(() => {
    setRequestedView('mini');
    goBack();
  }, [goBack]);

  if (closeModal) {
    return (
      <MentoringSessionCloseModal
        bookingId={call.bookingId}
        businessId={closeModal.businessId}
        presenceOk={closeModal.presenceOk}
        onDone={() => {
          setCloseModal(null);
          endCall(call.bookingId, 'timeUp');
          goBack();
        }}
      />
    );
  }

  if (showStage) {
    return (
      <CallStage
        box={box}
        meeting={meeting}
        snapshot={snapshot}
        name={name}
        avatarUrl={avatarUrl}
        selfName={selfName}
        selfAvatarUrl={selfAvatarUrl}
        serviceTitle={call.join.serviceTitle || t('mentoringSessionTitle')}
        hours={formatHours(call.join.startsAt, call.join.endsAt, localeTag(language))}
        startClock={formatClock(call.join.startsAt, localeTag(language))}
        startsAt={call.join.startsAt}
        endsAt={call.join.endsAt}
        reconnecting={reconnecting}
        endsSoon={endsSoon}
        beforeStart={beforeStart}
        deviceError={deviceError}
        inApp={typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent)}
        audioBlocked={audio.blocked}
        onResumeAudio={audio.resume}
        onMinimize={minimize}
        onHangUp={() => finish('left')}
      />
    );
  }

  const { remote, remoteVideo, selfVideo } = snapshot;
  const picture = remote
    ? remoteVideo
      ? <ParticipantVideo source={remote} />
      : <MiniFace avatarUrl={avatarUrl} />
    : meeting && selfVideo
      ? <ParticipantVideo source={meeting.self} mirror />
      : <MiniFace avatarUrl={selfAvatarUrl} />;

  return (
    <CallMini name={name} muted={!snapshot.selfAudio} onExpand={expand}>
      {picture}
    </CallMini>
  );
}

/** The minimised window when there is no picture to show: the face, centred. */
function MiniFace({ avatarUrl }: { avatarUrl: string | null }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#131315]">
      <Avatar src={avatarUrl} alt="" className="h-14 w-14 overflow-hidden rounded-full border border-white/25" />
    </div>
  );
}
