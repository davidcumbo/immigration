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
import { socialQueryOptions } from '../../lib/queryOptions';
import { PinBubble } from './PinCard';
import { PinDetailSheet } from './PinDetailSheet';
import { CreatePinModal } from './CreatePinModal';
import { TrackingBadge } from './TrackingBadge';
import { cn } from '../../lib/utils';
import type { NearbyGeoPin } from '../../types/geoPin';
import { requestUserMedia } from '../../lib/permissionAsk';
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
  const queryKey = pose ? nearbyPinsQueryKey(pose.latitude, pose.longitude) : ['geo-pins-nearby', 0, 0, 50] as const;
  const { data: pins = [], refetch } = useQuery({
    ...socialQueryOptions(),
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

  // The camera opens on every mode, including RADAR — tapping the camera
  // button must always show the camera, never bounce the user to another
  // screen. RADAR only means there is no compass to anchor the overlay to
  // true north; the live feed and tap-to-place still work (see hasHeading
  // below), just without pins floating at a bearing-accurate position.
  //
  // WebXR is the one exception: the browser itself composites the passthrough
  // camera and the overlay div becomes its 'dom-overlay' root, so no <video>
  // is rendered for that mode.
  useEffect(() => {
    if (session.status !== 'active' || session.mode === 'WEBXR') return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await requestUserMedia({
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
  //
  // Without a heading (RADAR: no compass, no usable motion sensors either)
  // there is no bearing to place a bubble at, so it is hidden rather than
  // drawn at a fake position — the bottom strip (hasHeading below) is how
  // pins stay reachable on those devices.
  useEffect(() => {
    if (session.status !== 'active') return;

    // Overlay size is read once per resize, not per frame: calling
    // getBoundingClientRect() inside the loop would force a synchronous layout
    // on every tick, which is the classic layout-thrash that makes an overlay
    // stutter exactly when it needs to be smoothest.
    const overlay = overlayRef.current;
    let width = overlay?.clientWidth ?? window.innerWidth;
    let height = overlay?.clientHeight ?? window.innerHeight;
    const resizeObserver = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) { width = box.width; height = box.height; }
    });
    if (overlay) resizeObserver.observe(overlay);

    // Last written value per element, so an unchanged frame writes nothing.
    const lastWritten = new Map<string, string>();
    let raf = 0;

    const tick = () => {
      const currentPose = poseRef.current;
      const canOrient = currentPose?.heading != null;
      for (const pin of pinsRef.current) {
        const el = pinElRefs.current.get(pin.id);
        if (!el) continue;
        const projection = canOrient ? projectToScreen(currentPose!, pin, PROJECTION_OPTS) : null;

        if (projection?.visible) {
          // Position via transform ONLY. Writing `left`/`top` (as this used to)
          // makes the browser re-run layout for every pin every frame, and
          // rounds to whole CSS pixels — so a pin snapped between pixels
          // instead of moving smoothly, reading as jitter on top of whatever
          // sensor noise was already there. A transform is composited: it is
          // sub-pixel accurate and skips layout and paint entirely.
          const x = projection.x * width;
          const y = projection.y * height;
          const transform =
            `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) ` +
            `translate(-50%, -50%) scale(${projection.scale.toFixed(3)})`;

          if (lastWritten.get(pin.id) !== transform) {
            el.style.transform = transform;
            lastWritten.set(pin.id, transform);
          }
          if (el.style.visibility !== 'visible') el.style.visibility = 'visible';
        } else if (el.style.visibility !== 'hidden') {
          // visibility rather than display: toggling `display` adds/removes the
          // element from layout, forcing a reflow each time a pin crosses the
          // edge of the field of view.
          el.style.visibility = 'hidden';
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
    };
  }, [session.status, poseRef]);

  // True once the pose stream has actually delivered a heading. Cheap to poll
  // per pose tick since `pose` is already throttled by the engine.
  const hasHeading = pose?.heading != null;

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

  /**
   * Anchors a new pin on the ray through the tapped point. Without a heading
   * there is no ray to compute — screenToWorld would silently assume 0°/north,
   * which is worse than not projecting at all — so the pin is dropped at the
   * observer's own GPS position instead, same as creating one from PinsPage.
   */
  const placeAt = (screenX: number, screenY: number) => {
    const observer = poseRef.current;
    if (session.status !== 'active' || !observer) return;
    if (observer.heading == null) {
      setPlacement(observer);
      return;
    }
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
    <div data-always-dark className="fixed inset-0 z-[60] bg-black text-white select-none">
      {active && session.mode !== 'WEBXR' && (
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
            className="absolute left-0 top-0 pointer-events-auto himmih-pin-anchor"
            style={{ visibility: 'hidden' }}
          >
            <PinBubble pin={pin} onOpen={() => setSelected(pin)} />
          </div>
        ))}
      </div>

      {active && hasHeading && (
        <>
          {/* Aiming reticle — the pin lands where this sits when you use the
              Criar Pin button, or wherever you tap directly. Only meaningful
              with a real heading, so it's not shown otherwise. */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
            <div className="himmih-reticle">
              <span className="himmih-reticle-dot" />
            </div>
          </div>

          <div className="absolute bottom-28 left-0 right-0 text-center pointer-events-none px-6">
            <p className="text-xs font-bold text-white/70 drop-shadow">{t('pinsTapToPlaceHint')}</p>
          </div>
        </>
      )}

      {active && !hasHeading && (
        // Be explicit about WHY notes aren't floating in the scene. Without a
        // magnetometer/gyroscope there is no way to know where the camera is
        // pointing, so world-anchoring is impossible — not broken. Saying so
        // stops the docked strip below from reading as a failed AR overlay.
        <div className="absolute top-16 left-4 right-4 flex justify-center pointer-events-none">
          <p className="himmih-glass himmih-notice text-xs font-bold text-white/80 text-center max-w-sm">
            {t('pinsNoSensorsNotice')}
          </p>
        </div>
      )}

      {active && !hasHeading && pins.length > 0 && (
        // No compass to float bubbles at a bearing, but the notes are still
        // right here — a docked strip keeps them reachable instead of hidden.
        <div className="absolute bottom-28 left-0 right-0 px-4">
          <div className="flex gap-2 overflow-x-auto pb-1 max-w-md mx-auto">
            {pins.map((pin) => (
              <div key={pin.id} className="shrink-0">
                <PinBubble pin={pin} onOpen={() => setSelected(pin)} />
              </div>
            ))}
          </div>
        </div>
      )}

      {active && (
        <>

          {/* Radar */}
          <div className="himmih-radar absolute bottom-28 right-4 w-20 h-20 rounded-full">
            <div className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white z-10" />
            {radarDots.map((dot) => (
              <span
                key={dot.id}
                style={{ left: `${dot.x}%`, top: `${dot.y}%` }}
                className="himmih-radar-dot absolute w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent z-10"
              />
            ))}
          </div>

          {/* Bottom toolbar */}
          <div className="absolute bottom-0 left-0 right-0 px-4 pb-6 pt-4">
            <div className="himmih-glass flex items-center justify-around max-w-md mx-auto rounded-2xl py-2">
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
                <button onClick={handleOpenCamera} className="w-full py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm">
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
                <p className="himmih-title">{t('pinsOpenCamera')}</p>
                <p className="text-sm font-semibold text-white/60 mb-6 leading-relaxed">{t('pinsCameraPermissionsNote')}</p>
                <button onClick={handleOpenCamera} className="w-full py-3 bg-cta text-cta-foreground border border-cta font-semibold text-xs rounded-sm flex items-center justify-center gap-2">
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
