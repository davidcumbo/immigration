import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Camera, Loader2, AlertTriangle, Map as MapIcon, List, PlusCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession, toDbTrackingMode } from '../../spatial-engine';
import { canAutoStartCamera } from '../../spatial-engine/permissions';
import { projectToScreen, screenToWorld, bearingDegrees } from '../../spatial-engine/geoMath';
import type { Pose } from '../../spatial-engine/types';
import { getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { PinBubble } from './PinCard';
import { PinDetailSheet } from './PinDetailSheet';
import { CreatePinModal } from './CreatePinModal';
import { TrackingBadge } from './TrackingBadge';
import { cn } from '../../lib/utils';
import type { NearbyGeoPin } from '../../types/geoPin';
import './spatial.css';

const FOV_DEGREES = 60;
const MAX_RENDER_DISTANCE_METERS = 50;
// A camera gives direction but no depth, so a tapped pin is anchored this far
// along the view ray — roughly "the wall/thing in front of you" indoors and on
// a street, without pretending we measured it.
const PLACEMENT_DISTANCE_METERS = 6;
const PROJECTION_OPTS = { fovDegrees: FOV_DEGREES, maxRenderDistance: MAX_RENDER_DISTANCE_METERS };

export function PinCameraView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const session = useSpatialSession();
  const queryClient = useQueryClient();

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pinElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pinsRef = useRef<NearbyGeoPin[]>([]);
  // Full-rate pose straight from the engine — the throttled `session.pose`
  // state is only used for the (infrequent) nearby-pins query below.
  const poseRef = session.poseRef;

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [selected, setSelected] = useState<NearbyGeoPin | null>(null);
  const [placement, setPlacement] = useState<Pose | null>(null);

  const pose = session.pose;
  const queryKey = pose ? nearbyPinsQueryKey(pose.latitude, pose.longitude) : ['geo-pins-nearby', 0, 0] as const;
  const { data: pins = [], refetch } = useQuery({
    queryKey,
    queryFn: () => getNearbyPins(pose!.latitude, pose!.longitude),
    enabled: !!pose,
  });

  useEffect(() => { pinsRef.current = pins; }, [pins]);

  // Re-open the camera without a second tap when the browser has already
  // remembered the grants. The gate only exists to trigger a prompt; once
  // there is no prompt left to trigger, it is pure friction.
  useEffect(() => {
    let cancelled = false;
    if (session.status !== 'idle') return;
    canAutoStartCamera().then((can) => {
      if (!cancelled && can) session.start({ overlayRoot: overlayRef.current ?? undefined });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status]);

  // RADAR is the mode for devices that can't orient an overlay at all. There is
  // no camera experience to show, so hand over to the radar/list screen rather
  // than presenting a viewfinder whose pins could never be anchored.
  useEffect(() => {
    if (session.status === 'active' && session.mode === 'RADAR') navigate('/pins/radar', { replace: true });
  }, [session.status, session.mode, navigate]);

  // GPS mode: live camera feed behind the DOM overlay. WebXR mode needs no
  // <video> — the browser composites the AR camera passthrough itself and
  // the overlay div becomes its 'dom-overlay' root (passed at session start).
  useEffect(() => {
    // Every non-WebXR mode paints its own camera feed; WebXR composites the
    // passthrough itself and needs no <video>.
    if (session.status !== 'active' || session.mode === 'WEBXR' || session.mode === 'RADAR') return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        if (!cancelled) setCameraError(err?.name === 'NotAllowedError' ? t('cameraDenied') : t('cameraUnavailable'));
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, [session.status, session.mode, t]);

  // Positions pin cards every animation frame from the latest pose — kept
  // imperative (direct style writes, no React state) so this stays cheap
  // enough to hold 60fps; only the pin *set* goes through React (on refetch).
  useEffect(() => {
    if (session.status !== 'active') return;
    let raf = 0;
    const tick = () => {
      const currentPose = poseRef.current;
      if (currentPose) {
        for (const pin of pinsRef.current) {
          const el = pinElRefs.current.get(pin.id);
          if (!el) continue;
          const projection = projectToScreen(currentPose, pin, PROJECTION_OPTS);
          if (projection.visible) {
            el.style.display = 'block';
            el.style.left = `${projection.x * 100}%`;
            el.style.top = `${projection.y * 100}%`;
            el.style.transform = `translate(-50%, -50%) scale(${projection.scale})`;
          } else {
            el.style.display = 'none';
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [session.status, poseRef]);

  // Small radar in the corner: every nearby pin as a dot by bearing/distance,
  // so the user knows to turn around instead of assuming there is nothing here.
  const radarDots = useMemo(() => {
    if (!pose) return [];
    return pins.map((pin) => {
      const relative = bearingDegrees(pose, pin) - (pose.heading ?? 0);
      const radius = Math.min(pin.distance_meters / MAX_RENDER_DISTANCE_METERS, 1) * 42;
      const rad = ((relative - 90) * Math.PI) / 180;
      return { id: pin.id, x: 50 + radius * Math.cos(rad), y: 50 + radius * Math.sin(rad) };
    });
  }, [pins, pose]);

  const handleOpenCamera = () => {
    // Synchronous call from this click handler — required for the iOS
    // orientation-permission prompt session.start() triggers.
    session.start({ overlayRoot: overlayRef.current ?? undefined });
  };

  const handleClose = () => {
    session.stop();
    navigate('/pins');
  };

  /** Anchors a new pin on the ray through the tapped point. */
  const placeAt = (screenX: number, screenY: number) => {
    const observer = poseRef.current;
    if (session.status !== 'active' || !observer) return;
    const target = screenToWorld(observer, screenX, screenY, PLACEMENT_DISTANCE_METERS, PROJECTION_OPTS);
    setPlacement({
      ...observer,
      latitude: target.latitude,
      longitude: target.longitude,
      altitude: target.altitude ?? null,
    });
  };

  const handleTapPlace = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    placeAt((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  };

  const active = session.status === 'active';

  return (
    <div className="fixed inset-0 z-[60] bg-black text-white select-none">
      {active && session.mode !== 'WEBXR' && session.mode !== 'RADAR' && (
        <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover" />
      )}

      {/* Tap layer sits below the pins so tapping a pin opens it instead of
          dropping a new one on top of it. */}
      {active && <div onClick={handleTapPlace} className="absolute inset-0" />}

      <div ref={overlayRef} className="absolute inset-0 overflow-hidden pointer-events-none">
        {pins.map((pin) => (
          <div
            key={pin.id}
            ref={(el) => {
              if (el) pinElRefs.current.set(pin.id, el);
              else pinElRefs.current.delete(pin.id);
            }}
            className="absolute pointer-events-auto"
            style={{ display: 'none' }}
          >
            <PinBubble pin={pin} onOpen={() => setSelected(pin)} />
          </div>
        ))}
      </div>

      {active && (
        <>
          {/* Aiming reticle — the pin lands where this sits when you use the
              Criar Pin button, or wherever you tap directly. */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
            <div className="immih-reticle">
              <span className="immih-reticle-dot" />
            </div>
          </div>

          <div className="absolute bottom-28 left-0 right-0 text-center pointer-events-none px-6">
            <p className="text-xs font-bold text-white/70 drop-shadow">{t('pinsTapToPlaceHint')}</p>
          </div>

          {/* Radar */}
          <div className="immih-radar absolute bottom-28 right-4 w-20 h-20 rounded-full">
            <div className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white z-10" />
            {radarDots.map((dot) => (
              <span
                key={dot.id}
                style={{ left: `${dot.x}%`, top: `${dot.y}%` }}
                className="immih-radar-dot absolute w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent z-10"
              />
            ))}
          </div>

          {/* Bottom toolbar */}
          <div className="absolute bottom-0 left-0 right-0 px-4 pb-6 pt-4">
            <div className="immih-glass flex items-center justify-around max-w-md mx-auto rounded-2xl py-2">
              <ToolbarButton icon={MapIcon} label={t('pinsMap')} onClick={() => navigate('/pins/map')} />
              <ToolbarButton icon={List} label={t('pinsList')} onClick={() => navigate('/pins/radar')} />
              <button
                onClick={() => placeAt(0.5, 0.5)}
                aria-label={t('pinsCreate')}
                className="w-16 h-16 rounded-full border-4 border-white bg-white/20 active:scale-95 transition-transform"
              />
              <ToolbarButton icon={PlusCircle} label={t('pinsCreate')} onClick={() => placeAt(0.5, 0.5)} />
              <ToolbarButton icon={X} label={t('close')} onClick={handleClose} />
            </div>
          </div>
        </>
      )}

      {!active && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-black">
          <div className="max-w-sm w-full text-center">
            {session.status === 'error' ? (
              <>
                <div className="w-16 h-16 bg-white/5 rounded-sm border border-white/10 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle size={28} className="text-white/70" />
                </div>
                <p className="text-sm font-semibold mb-2">
                  {session.error === 'orientation_permission_denied' ? t('pinsOrientationDenied') : t('pinsCameraSessionError')}
                </p>
                {/* The raw reason: without it, a failure in the field is
                    indistinguishable from any other and impossible to debug. */}
                {session.error && session.error !== 'orientation_permission_denied' && (
                  <p className="text-xs font-bold text-white/40 mb-6 break-words">{session.error}</p>
                )}
                <button onClick={handleOpenCamera} className="w-full py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm">
                  {t('tryAgain')}
                </button>
              </>
            ) : session.status === 'starting' ? (
              <>
                <Loader2 size={28} className="animate-spin mx-auto mb-4 text-accent" />
                <p className="text-sm font-semibold text-white/80">{t('pinsCapturingLocation')}</p>
              </>
            ) : (
              <>
                <div className="w-16 h-16 bg-accent/10 rounded-sm border border-accent/20 flex items-center justify-center mx-auto mb-4">
                  <Camera size={28} className="text-accent" />
                </div>
                <h2 className="text-base font-semibold mb-2">{t('pinsOpenCamera')}</h2>
                <p className="text-sm font-semibold text-white/60 mb-6 leading-relaxed">{t('pinsCameraPermissionsNote')}</p>
                <button onClick={handleOpenCamera} className="w-full py-3 bg-accent text-accent-foreground border border-accent font-semibold text-xs rounded-sm flex items-center justify-center gap-2">
                  <Camera size={14} /> {t('pinsOpenCamera')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <button onClick={handleClose} className="absolute top-4 right-4 z-10 p-2.5 bg-black/60 border border-white/10 rounded-full text-white">
        <X size={18} />
      </button>

      {active && <TrackingBadge mode={session.mode} className="absolute top-4 left-4 z-10" />}

      {active && cameraError && (
        <div className="absolute top-16 left-4 right-4 p-3 bg-black/70 border border-white/10 rounded-sm text-center">
          <p className="text-xs font-bold text-white/80">{cameraError}</p>
        </div>
      )}

      {placement && (
        <CreatePinModal
          placedPose={placement}
          trackingMode={toDbTrackingMode(session.mode)}
          onClose={() => setPlacement(null)}
          onCreated={() => { refetch(); queryClient.invalidateQueries({ queryKey: ['geo-pins-nearby'] }); }}
        />
      )}

      {selected && (
        <PinDetailSheet
          pin={selected}
          currentUserId={user?.id ?? null}
          isAdmin={profile?.role === 'admin'}
          onClose={() => setSelected(null)}
          onChanged={() => { refetch(); queryClient.invalidateQueries({ queryKey: ['geo-pins-nearby'] }); }}
        />
      )}
    </div>
  );
}

function ToolbarButton({ icon: Icon, label, onClick }: { icon: typeof MapIcon; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cn('flex flex-col items-center gap-1 px-2 py-1 text-white/90 active:scale-95 transition-transform')}>
      <Icon size={20} />
      <span className="text-xs font-bold">{label}</span>
    </button>
  );
}
