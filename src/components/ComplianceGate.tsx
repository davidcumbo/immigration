import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, MapPin, Loader2, RefreshCw, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';

/**
 * Blocking gate for admin-issued compliance demands (retake profile photo / share GPS).
 *
 * This modal is the polite half of the mechanism only. The binding half is in
 * supabase/migrations/20260726000002_forced_compliance.sql: while a demand is
 * pending, RESTRICTIVE RLS policies reject every content write the user attempts,
 * and only the SECURITY DEFINER fulfil RPCs can close a demand — after the server
 * has verified a fresh capture in the private evidence bucket. Removing this
 * component from the DOM therefore unlocks nothing.
 */

interface Demand {
  id: string;
  demand_type: 'photo' | 'gps';
  reason: string | null;
  requested_at: string;
}

/** Also the floor for focus-triggered refetches, so both paths share one budget. */
const POLL_INTERVAL_MS = 60_000;

export function ComplianceGate() {
  const { user, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const [demands, setDemands] = useState<Demand[]>([]);
  const [ready, setReady] = useState(false);

  // Keyed on the id, not the user object: AuthContext hands back a fresh object
  // on every token refresh, so depending on the object rebuilt this callback,
  // tore down the effect below and fired an extra immediate fetch each time.
  const userId = user?.id ?? null;
  const inFlight = useRef(false);
  const lastFetchedAt = useRef(0);

  const fetchDemands = useCallback(async () => {
    if (!userId) { setDemands([]); return; }
    // Single-flight: a focus event landing on top of an in-progress poll must
    // not open a second request.
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const { data } = await supabase
        .from('compliance_demands')
        .select('id, demand_type, reason, requested_at')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .order('requested_at', { ascending: true });
      setDemands((data as Demand[]) || []);
      setReady(true);
      lastFetchedAt.current = Date.now();
    } finally {
      inFlight.current = false;
    }
  }, [userId]);

  useEffect(() => {
    fetchDemands();
    if (!userId) return;

    // A demand issued while the user is online must lock the app, and a tab left
    // open must not be usable as an escape hatch. Polling + refocus is what
    // provides that: `compliance_demands` is not in the supabase_realtime
    // publication, so a postgres_changes channel here never fired a single event
    // (it only cost a subscription). Worst case the modal appears 60s late —
    // and it is cosmetic anyway, since the RESTRICTIVE policies in
    // 20260726000002_forced_compliance.sql reject the writes server-side
    // whether or not this component has noticed yet.
    // Refetch on focus, but never more often than the poll interval itself. A
    // burst of focus events (alt-tabbing, or a window manager that fires focus
    // repeatedly) must not become a burst of requests: production edge logs for
    // 2026-08-26 recorded 926 compliance_demands requests from a single user
    // across 410 minutes — more than double what the interval alone can produce.
    const onFocus = () => {
      if (Date.now() - lastFetchedAt.current >= POLL_INTERVAL_MS) fetchDemands();
    };
    // Polling a hidden tab buys nothing — the modal cannot be seen, and the
    // RESTRICTIVE policies reject the writes server-side either way.
    const tick = () => {
      if (document.visibilityState === 'visible') fetchDemands();
    };
    window.addEventListener('focus', onFocus);
    const interval = window.setInterval(tick, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [userId, fetchDemands]);

  // Photo first when both are pending — one demand at a time, no skipping.
  const active = demands.find((d) => d.demand_type === 'photo') || demands[0];

  // Escape, Tab-out and background scrolling are all disabled while locked.
  useEffect(() => {
    if (!active) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const swallow = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('keydown', swallow, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', swallow, true);
    };
  }, [active]);

  if (!ready || !active) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/90 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-lg bg-background border border-border rounded-sm overflow-hidden max-h-[92vh] overflow-y-auto">
        <div className="p-6 border-b border-border flex items-start gap-3">
          <div className="p-2 bg-accent/10 rounded-sm text-accent border border-accent/20 shrink-0">
            <ShieldAlert size={18} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {active.demand_type === 'photo' ? t('forcedPhotoTitle') : t('forcedGpsTitle')}
            </h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {active.demand_type === 'photo' ? t('forcedPhotoDesc') : t('forcedGpsDesc')}
            </p>
            {active.reason && (
              <p className="text-xs text-accent mt-2 font-semibold">{active.reason}</p>
            )}
          </div>
        </div>

        {active.demand_type === 'photo'
          ? <PhotoDemand key={active.id} userId={user!.id} onDone={() => { refreshProfile?.(); fetchDemands(); }} />
          : <GpsDemand key={active.id} onDone={fetchDemands} />}

        <div className="px-6 pb-6">
          <p className="text-xs text-muted-foreground opacity-70 leading-relaxed">
            {t('forcedLockNotice')}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Photo: live camera only. There is no file input anywhere in this flow, so a
// gallery image cannot be submitted through the UI.
// ---------------------------------------------------------------------------
function PhotoDemand({ userId, onDone }: { userId: string; onDone: () => void }) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    setError(null);
    setStarting(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => { /* autoplay retry handled by the poster */ });
      }
    } catch (err: any) {
      setError(err?.name === 'NotAllowedError' ? t('cameraDenied') : t('cameraUnavailable'));
    } finally {
      setStarting(false);
    }
  }, [t]);

  useEffect(() => {
    startCamera();
    return () => { stopCamera(); };
  }, [startCamera, stopCamera]);

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const size = Math.min(video.videoWidth, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Centre-crop the live frame to a square, mirrored like the preview.
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      (video.videoWidth - size) / 2, (video.videoHeight - size) / 2, size, size,
      0, 0, size, size
    );
    canvas.toBlob((blob) => {
      if (!blob) return;
      setShot({ blob, url: URL.createObjectURL(blob) });
      stopCamera();
    }, 'image/jpeg', 0.9);
  };

  const retake = () => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    startCamera();
  };

  const submit = async () => {
    if (!shot) return;
    setSubmitting(true);
    setError(null);
    try {
      // 1. Evidence copy into the private bucket. It lives in the same database
      //    as the RPC, which is how the server can prove the capture is fresh.
      const evidencePath = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage
        .from('compliance-photos')
        .upload(evidencePath, shot.blob, { contentType: 'image/jpeg', upsert: false });
      if (uploadError) throw uploadError;

      // 2. Public copy that becomes the new avatar (R2, same path the app uses).
      const { url } = await uploadToR2('avatars', shot.blob, { filename: 'compliance.jpg' });

      // 3. Only the server may close the demand.
      const { error: rpcError } = await supabase.rpc('fulfill_photo_demand', {
        p_evidence_path: evidencePath,
        p_avatar_url: url,
      });
      if (rpcError) throw rpcError;

      onDone();
    } catch (err: any) {
      setError(err?.message || t('forcedSubmitError'));
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="relative aspect-square w-full max-w-xs mx-auto bg-surface border border-border rounded-sm overflow-hidden">
        {shot ? (
          <img src={shot.url} alt="" className="w-full h-full object-cover" />
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover -scale-x-100"
            />
            {starting && (
              <div className="absolute inset-0 flex items-center justify-center bg-surface">
                <Loader2 className="animate-spin text-accent" size={24} />
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <p className="text-xs text-red-500 font-semibold text-center leading-relaxed">{error}</p>
      )}

      <div className="flex gap-3">
        {shot ? (
          <>
            <button
              onClick={retake}
              disabled={submitting}
              className="flex-1 py-3 bg-surface border border-border text-xs font-semibold text-foreground rounded-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw size={14} /> {t('retakePhoto')}
            </button>
            <button
              onClick={submit}
              disabled={submitting}
              className="flex-1 py-3 bg-accent text-accent-foreground text-xs font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="animate-spin" size={14} /> : <CheckCircle2 size={14} />}
              {t('sendPhoto')}
            </button>
          </>
        ) : error ? (
          <button
            onClick={startCamera}
            className="flex-1 py-3 bg-accent text-accent-foreground text-xs font-semibold rounded-sm flex items-center justify-center gap-2"
          >
            <RefreshCw size={14} /> {t('tryAgain')}
          </button>
        ) : (
          <button
            onClick={capture}
            disabled={starting}
            className="flex-1 py-3 bg-accent text-accent-foreground text-xs font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Camera size={14} /> {t('takePhoto')}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// GPS: a live fix is requested with maximumAge 0 so a cached position from an
// earlier session cannot be replayed.
// ---------------------------------------------------------------------------
function GpsDemand({ onDone }: { onDone: () => void }) {
  const { t } = useLanguage();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const share = () => {
    setBusy(true);
    setError(null);
    if (!navigator.geolocation) {
      setError(t('gpsUnavailable'));
      setBusy(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const { error: rpcError } = await supabase.rpc('fulfill_gps_demand', {
            p_latitude: position.coords.latitude,
            p_longitude: position.coords.longitude,
            p_accuracy: position.coords.accuracy ?? null,
          });
          if (rpcError) throw rpcError;
          onDone();
        } catch (err: any) {
          setError(err?.message || t('forcedSubmitError'));
          setBusy(false);
        }
      },
      (err) => {
        setError(err.code === err.PERMISSION_DENIED ? t('gpsDenied') : t('gpsUnavailable'));
        setBusy(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-center py-8 bg-surface border border-border rounded-sm">
        <MapPin size={40} className={cn("text-accent", busy && "animate-pulse")} />
      </div>

      {error && (
        <p className="text-xs text-red-500 font-semibold text-center leading-relaxed">{error}</p>
      )}

      <button
        onClick={share}
        disabled={busy}
        className="w-full py-3 bg-accent text-accent-foreground text-xs font-semibold rounded-sm flex items-center justify-center gap-2 disabled:opacity-60"
      >
        {busy ? <Loader2 className="animate-spin" size={14} /> : <MapPin size={14} />}
        {error ? t('tryAgain') : t('shareLocation')}
      </button>
    </div>
  );
}

export default ComplianceGate;
