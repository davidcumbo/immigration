import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Mic, MicOff, Minimize2, MonitorUp, MoreHorizontal, PhoneOff, SwitchCamera, Video, VideoOff, Volume2 } from 'lucide-react';
import { useLanguage } from '../../../lib/LanguageContext';
import type { DeviceErrorKey } from '../../../lib/mentoring';
import { Avatar } from '../../Avatar';
import type { StoryBox } from '../../story/useStoryBox';
import { CallDevicesSheet } from './CallDevicesSheet';
import { CallDisc, CallFooter, CallFrame, FrameAction } from './CallFrame';
import { ParticipantVideo, TrackVideo } from './CallVideo';
import { mirrorsCamera, nextCamera } from './callDevices';
import { cornerPosition, isTap, nearestCorner, type Bounds, type Corner } from './callLayout';
import type { Meeting } from './callTypes';
import type { CallSnapshot } from './useMeetingSnapshot';
import { CountdownDial } from '../session/CountdownDial';
import { useSecondTick } from '../session/useSessionPhase';

/**
 * Before the start, the call waits (the owner: "mesmo entrando, a sessão só começa logo que bater
 * o tempo"): the leader's countdown in the middle of the card, over this device's own camera.
 */
function WaitingCountdown({ startsAt, startClock }: { startsAt: string; startClock: string }) {
  const { t } = useLanguage();
  const now = useSecondTick(true);
  const label = t('sessionStartsAt').replace('{time}', startClock);
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 px-4">
      <CountdownDial remainingMs={Date.parse(startsAt) - now} size={168} label={label} />
      <GlassPill>{label}</GlassPill>
    </div>
  );
}

/** A glass line over the video: waiting, reconnecting, "tap to hear". */
function GlassPill({ children, onClick, role = 'status' }: { children: ReactNode; onClick?: () => void; role?: 'status' | 'alert' }) {
  const className = 'ui-liquid ui-liquid--dark inline-flex max-w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-full px-4 py-2 text-center text-[13px] font-bold text-white';
  if (onClick) {
    return <button type="button" onClick={onClick} className={className}>{children}</button>;
  }
  return <p role={role} className={className}>{children}</p>;
}

/**
 * Someone whose camera is off: their photo and name, centred on the card — or, in the small
 * window, the photo alone with the camera-off sign (a name and a sentence do not fit 96px).
 */
function CameraOffCard({ name, avatarUrl, note, compact = false }: { name: string; avatarUrl: string | null; note: string; compact?: boolean }) {
  if (compact) {
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0A0A0B]" title={note}>
        <Avatar src={avatarUrl} alt="" className="h-11 w-11 overflow-hidden rounded-full border border-white/25" />
        <VideoOff size={14} className="text-white/60" aria-label={note} />
      </div>
    );
  }
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0A0A0B] px-6 text-center">
      <Avatar src={avatarUrl} alt="" className="h-24 w-24 overflow-hidden rounded-full border border-white/25" />
      <p className="max-w-full truncate text-base font-bold text-white">{name}</p>
      <p className="text-xs font-semibold text-white/60">{note}</p>
    </div>
  );
}

/** The card's own size, followed through resizes — the self view's corners are measured against it. */
function useCardSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const read = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

const SELF_SIZE = { width: 96, height: 136 };
/** Clear of the header row above and of the glass controls below. */
const SELF_INSET = { side: 12, top: 64, bottom: 100 };

/**
 * The small window on the card: dragged anywhere, it settles in the nearest corner; tapped, it
 * swaps with the big picture (WhatsApp's call). Its corner is kept for the rest of the call.
 */
function FloatingTile({ card, children, onTap, label }: { card: { width: number; height: number }; children: ReactNode; onTap: () => void; label: string }) {
  const [corner, setCorner] = useState<Corner>('bottom-right');
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const [settling, setSettling] = useState(false);
  const start = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  /** A drag ends in a click the browser sends anyway: that one click is not a tap. */
  const justDragged = useRef(false);
  const bounds: Bounds = { left: SELF_INSET.side, top: SELF_INSET.top, right: card.width - SELF_INSET.side, bottom: card.height - SELF_INSET.bottom };
  const resting = cornerPosition(corner, SELF_SIZE, bounds);
  const position = drag ?? resting;

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, y: event.clientY, left: position.left, top: position.top, moved: false };
    setSettling(false);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!from.moved && isTap(dx, dy)) return;
    from.moved = true;
    setDrag({
      left: Math.min(Math.max(from.left + dx, 0), Math.max(0, card.width - SELF_SIZE.width)),
      top: Math.min(Math.max(from.top + dy, 0), Math.max(0, card.height - SELF_SIZE.height)),
    });
  };
  const onPointerUp = () => {
    const from = start.current;
    start.current = null;
    if (!from?.moved) return;
    justDragged.current = true;
    if (drag) setCorner(nearestCorner(drag, SELF_SIZE, bounds));
    setSettling(true);
    setDrag(null);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      // The tap is a click — a finger, a mouse, a keyboard or a screen reader alike; the drag is the pointer's alone.
      onClick={() => {
        if (justDragged.current) {
          justDragged.current = false;
          return;
        }
        onTap();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onTap();
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-settling={settling ? 'true' : undefined}
      className="call-float absolute z-20 cursor-grab overflow-hidden rounded-[14px] border border-white/25 bg-[#131315] shadow-[0_6px_22px_rgba(0,0,0,0.32)] active:cursor-grabbing"
      style={{ left: position.left, top: position.top, width: SELF_SIZE.width, height: SELF_SIZE.height }}
    >
      {children}
    </div>
  );
}

export interface CallStageProps {
  box: StoryBox;
  meeting: Meeting | null;
  snapshot: CallSnapshot;
  name: string;
  avatarUrl: string | null;
  selfName: string;
  selfAvatarUrl: string | null;
  serviceTitle: string;
  hours: string;
  /** "23:00": when the session starts, in the viewer's own zone. */
  startClock: string;
  startsAt: string;
  endsAt: string;
  reconnecting: boolean;
  endsSoon: boolean;
  /** Before the start: the room is joined only then, and the card shows the countdown. */
  beforeStart: boolean;
  deviceError: DeviceErrorKey | null;
  inApp: boolean;
  audioBlocked: boolean;
  onResumeAudio: () => void;
  onMinimize: () => void;
  onHangUp: () => void;
}

/**
 * The call, full screen — the story viewer's frame with the video in the card (CallFrame). Before
 * the other party arrives the card is this device's own camera with "Waiting for …"; once they
 * are in, theirs fills the card (their shared screen, whole, when they share one) and this
 * device's own sits in the small window. The glass controls on the card: camera, flip (a phone
 * with two cameras) or share screen (a computer), microphone, end.
 */
export function CallStage(props: CallStageProps) {
  const { box, meeting, snapshot, name, avatarUrl, selfName, selfAvatarUrl } = props;
  const { t } = useLanguage();
  const cardRef = useRef<HTMLDivElement>(null);
  const card = useCardSize(cardRef);
  const [swapped, setSwapped] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [canFlip, setCanFlip] = useState(false);
  const [selfMirrored, setSelfMirrored] = useState(true);
  const busy = useRef({ audio: false, video: false, screen: false, flip: false });

  // A phone with two cameras gets the flip button; every camera change re-reads which side is in use.
  useEffect(() => {
    if (!meeting) return undefined;
    let cancelled = false;
    const read = () => {
      setSelfMirrored(mirrorsCamera(meeting.self.getCurrentDevices().video?.label));
      if (box.isDesktop) return;
      void meeting.self.getVideoDevices().then((cameras) => {
        if (!cancelled) setCanFlip(cameras.length > 1);
      }).catch(() => undefined);
    };
    read();
    meeting.self.on('deviceUpdate', read);
    meeting.self.on('videoUpdate', read);
    return () => {
      cancelled = true;
      meeting.self.removeListener('deviceUpdate', read);
      meeting.self.removeListener('videoUpdate', read);
    };
  }, [meeting, box.isDesktop]);

  const once = useCallback((kind: keyof typeof busy.current, work: () => Promise<unknown>) => {
    if (busy.current[kind]) return;
    busy.current[kind] = true;
    void work().catch(() => undefined).finally(() => {
      busy.current[kind] = false;
    });
  }, []);

  const self = meeting?.self ?? null;
  const toggleMic = () => self && once('audio', () => (self.audioEnabled ? self.disableAudio() : self.enableAudio()));
  const toggleCamera = () => self && once('video', () => (self.videoEnabled ? self.disableVideo() : self.enableVideo()));
  const toggleScreen = () => self && once('screen', () => (self.screenShareEnabled ? self.disableScreenShare() : self.enableScreenShare()));
  const flip = () => self && once('flip', async () => {
    const cameras = await self.getVideoDevices();
    const next = nextCamera(cameras, self.getCurrentDevices().video?.deviceId);
    if (next) await self.setDevice(next);
  });

  const canShare = Boolean(
    box.isDesktop && self && typeof navigator !== 'undefined' && navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices
    && String(self.permissions.canProduceScreenshare) === 'ALLOWED',
  );

  const { remote, remoteVideo, remoteScreen, selfVideo, selfAudio, selfScreen } = snapshot;
  const waiting = !remote;
  // Who fills the card: the other party once in (or this device, when the small window was tapped).
  const selfInMain = waiting || swapped;

  // Each picture drawn for the card or, `compact`, for the small window.
  const selfView = (compact: boolean) => (self && selfVideo
    ? <ParticipantVideo source={self} mirror={selfMirrored} />
    : <CameraOffCard name={selfName} avatarUrl={selfAvatarUrl} note={t('mentoringCameraOff')} compact={compact} />);
  const remoteView = (compact: boolean) => (remote
    ? remoteScreen
      ? <TrackVideo track={remoteScreen} />
      : remoteVideo
        ? <ParticipantVideo source={remote} />
        : <CameraOffCard name={name} avatarUrl={avatarUrl} note={t('mentoringCameraOff')} compact={compact} />
    : null);

  const media = <div ref={cardRef} className="absolute inset-0">{selfInMain ? selfView(false) : remoteView(false)}</div>;

  // The session's time is at the end of the story line (CallFrame); beside the name, only a muted microphone.
  const meta = remote && !snapshot.remoteAudio
    ? <MicOff size={14} className="shrink-0 text-white/80" aria-label={t('mentoringMicOffState')} />
    : null;

  const actions = (
    <>
      {meeting && (
        <FrameAction label={t('mentoringMoreOptions')} onClick={() => setDevicesOpen(true)}>
          <MoreHorizontal size={18} />
        </FrameAction>
      )}
      <FrameAction label={t('mentoringMinimize')} onClick={props.onMinimize}>
        <Minimize2 size={20} />
      </FrameAction>
    </>
  );

  const overlay = (
    <>
      {!waiting && card.width > 0 && (
        <FloatingTile card={card} onTap={() => setSwapped((value) => !value)} label={t('mentoringSwapViews')}>
          {selfInMain ? remoteView(true) : selfView(true)}
        </FloatingTile>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-[4.5rem] z-20 flex flex-col items-center gap-2 px-4">
        {props.deviceError && (
          <div role="alert" className="ui-liquid ui-liquid--dark pointer-events-auto max-w-full rounded-[14px] border border-error px-4 py-2.5 text-center text-xs font-semibold text-error">
            <p>{t(props.deviceError)}</p>
            {props.inApp && <p className="mt-1">{t('mentoringErrInAppBrowser')}</p>}
          </div>
        )}
        {props.reconnecting && <GlassPill>{t('mentoringReconnecting')}</GlassPill>}
        {props.audioBlocked && (
          <span className="pointer-events-auto">
            <GlassPill onClick={props.onResumeAudio}>
              <Volume2 size={16} aria-hidden="true" />
              {t('mentoringTapForSound')}
            </GlassPill>
          </span>
        )}
        {selfScreen && <GlassPill>{t('mentoringSharingScreen')}</GlassPill>}
      </div>

      {props.beforeStart ? (
        <WaitingCountdown startsAt={props.startsAt} startClock={props.startClock} />
      ) : waiting && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-4">
          <GlassPill>{meeting ? t('mentoringWaitingFor').replace('{name}', name) : t('mentoringConnecting')}</GlassPill>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-5 z-20 flex items-center justify-center gap-4 px-3">
        <CallDisc label={selfVideo ? t('mentoringCamOff') : t('mentoringCamOn')} pressed={!selfVideo} onClick={toggleCamera} disabled={!self}>
          {selfVideo ? <Video size={22} /> : <VideoOff size={22} />}
        </CallDisc>
        {canFlip && (
          <CallDisc label={t('mentoringFlipCamera')} onClick={flip} disabled={!self || !selfVideo}>
            <SwitchCamera size={22} />
          </CallDisc>
        )}
        {canShare && (
          <CallDisc label={selfScreen ? t('mentoringStopShare') : t('mentoringShareScreen')} pressed={selfScreen} onClick={toggleScreen} disabled={!self}>
            <MonitorUp size={22} />
          </CallDisc>
        )}
        <CallDisc label={selfAudio ? t('mentoringMicOff') : t('mentoringMicOn')} pressed={!selfAudio} onClick={toggleMic} disabled={!self}>
          {selfAudio ? <Mic size={22} /> : <MicOff size={22} />}
        </CallDisc>
        <CallDisc label={t('mentoringHangUp')} onClick={props.onHangUp}>
          <PhoneOff size={22} />
        </CallDisc>
      </div>
    </>
  );

  return (
    <>
      <CallFrame
        box={box}
        raised
        label={t('mentoringSessionTitle')}
        startsAt={props.startsAt}
        endsAt={props.endsAt}
        name={name}
        avatarUrl={avatarUrl}
        meta={meta}
        actions={actions}
        media={media}
        overlay={overlay}
        footer={<CallFooter title={props.serviceTitle} detail={props.hours} warning={props.endsSoon ? t('mentoringEndsSoon') : null} />}
      />
      {devicesOpen && meeting && <CallDevicesSheet meeting={meeting} onClose={() => setDevicesOpen(false)} />}
    </>
  );
}

