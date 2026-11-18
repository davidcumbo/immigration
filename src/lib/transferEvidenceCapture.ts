import { prepareImageForUpload } from './imageCompression';
import { locateDevice, openFrontCamera, type DevicePosition } from './deviceCapture';

/**
 * The bank-transfer evidence, on the member's device (supabase/migrations/20261106170400_transfer_evidence.sql): just
 * before a bank-transfer request, HIMMIH TRIP records where the member is and takes a selfie — the member only allows it
 * (HIMMIH TRIP's own question, lib/permissionAsk.ts), everything else is automatic. The selfie is NEVER taken unseen:
 * the app's selfie host (src/transferEvidence/SelfieCapture.tsx) shows the camera with a 3-2-1 countdown and takes the
 * frame at the end of it, and the member may skip it. The location is never recorded unseen either: the selfie card
 * says so, and when no card is shown (camera refused or absent) the host shows a brief notice instead. Refused, missing
 * or failing, each part is simply left out and the request goes ahead; the staff queues then say "Sem selfie" /
 * "Sem localização". The whole capture is bounded by ONE deadline: past it, whatever was not obtained is left out and
 * the request proceeds, so a button never stays busy for ever.
 *
 * Framework-free and shared by immitrip.com, HIMMIH Ads and HIMMIH Business; each app sends the result to its own
 * gateway (worker/transferEvidence.ts), which measures the photo again whatever happened here.
 */

/** The reference prefix the evidence is for: the request it will be stamped into. */
export type TransferEvidencePurpose = 'HP' | 'HK' | 'HT' | 'HA' | 'HB' | 'HC' | 'HS';

/** A selfie in progress, handed to the app's host: it shows `stream` and calls `finish` once (null: no selfie). */
export interface SelfieSession {
  stream: MediaStream;
  finish(photo: Blob | null): void;
}

let selfieHost: ((session: SelfieSession | null) => void) | null = null;
let locationNoticeHost: (() => void) | null = null;

/** Mounted once per app (src/transferEvidence/SelfieCapture.tsx). Without a host no selfie is ever taken. */
export function setSelfieHost(host: (session: SelfieSession | null) => void): () => void {
  selfieHost = host;
  return () => { if (selfieHost === host) selfieHost = null; };
}

/** Mounted with the selfie host: shows "the device location is recorded with this request" when no selfie card did. */
export function setLocationNoticeHost(host: () => void): () => void {
  locationNoticeHost = host;
  return () => { if (locationNoticeHost === host) locationNoticeHost = null; };
}

/** What the countdown takes: a square frame of this many pixels a side at most (the server's profile is far above it). */
export const SELFIE_SIDE = 720;
/** A location fix is waited for this long at most: the request never waits on a device that cannot tell. */
const LOCATION_TIMEOUT_MS = 12_000;
/** The second, coarse try (network location) after an exact fix timed out or was unavailable. */
const COARSE_LOCATION_TIMEOUT_MS = 8_000;
/** However the host fares (a camera that never shows a frame), the selfie gives up after this long. */
const SELFIE_TIMEOUT_MS = 20_000;
/** The whole capture and its upload, together: past this the request goes ahead with whatever was recorded. */
export const CAPTURE_DEADLINE_MS = 45_000;

export interface CapturedEvidence {
  photo: { file: Blob; name: string; takenAt: string } | null;
  location: DevicePosition | null;
}

/** One capture run: once the deadline has passed, a camera that answers late is closed again and shown to nobody. */
interface Run { over: boolean }

async function takeSelfie(run: Run): Promise<{ photo: CapturedEvidence['photo']; shown: boolean }> {
  const host = selfieHost;
  if (!host) return { photo: null, shown: false };
  const stream = await openFrontCamera('transfer-evidence').catch(() => null);
  if (!stream) return { photo: null, shown: false };
  if (run.over) {
    stream.getTracks().forEach((track) => track.stop());
    return { photo: null, shown: false };
  }
  try {
    const shot = await new Promise<Blob | null>((resolve) => {
      let done = false;
      const finish = (photo: Blob | null) => { if (!done) { done = true; clearTimeout(timer); resolve(photo); } };
      const timer = setTimeout(() => finish(null), SELFIE_TIMEOUT_MS);
      host({ stream, finish });
    });
    if (!shot) return { photo: null, shown: true };
    const takenAt = new Date().toISOString();
    // Compressed on the device like every image the platform stores (AGENTS.md "Media Uploads").
    const prepared = await prepareImageForUpload(shot, 'selfie.jpg', 'standard');
    return { photo: { file: prepared.file, name: prepared.name, takenAt }, shown: true };
  } catch {
    return { photo: null, shown: true };
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    host(null);
  }
}

/** Where the member is (when allowed), then the selfie (when allowed, after the visible countdown). Never throws. */
export async function collectTransferEvidence(run: Run = { over: false }): Promise<CapturedEvidence & { selfieShown: boolean }> {
  const location = await locateDevice({ enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 30_000 }, 'transfer-evidence')
    // A computer has no GPS: the exact fix often times out or is "unavailable" while the network can still tell
    // roughly where the device is (the owner, 2026-11-07: a Business request came without its location). One more
    // try, coarse; the accuracy goes with it. A refusal is final — no second try, no second question.
    .catch((failure) => (failure === 'timeout' || failure === 'unavailable'
      ? locateDevice({ enableHighAccuracy: false, timeout: COARSE_LOCATION_TIMEOUT_MS, maximumAge: 300_000 })
      : Promise.reject(failure)))
    .catch(() => null);
  const { photo, shown } = run.over ? { photo: null, shown: false } : await takeSelfie(run).catch(() => ({ photo: null, shown: false }));
  // The location is never recorded unseen: the selfie card says so; without a card, the notice does.
  if (location && !shown && !run.over) locationNoticeHost?.();
  return { photo, location, selfieShown: shown };
}

/** The multipart body every gateway reads (worker/transferEvidence.ts); null when there is nothing to send. */
export function transferEvidenceForm(purpose: TransferEvidencePurpose, captured: CapturedEvidence): FormData | null {
  if (!captured.photo && !captured.location) return null;
  const form = new FormData();
  form.set('purpose', purpose);
  if (captured.photo) {
    form.set('file', captured.photo.file, captured.photo.name);
    form.set('photo_taken_at', captured.photo.takenAt);
  }
  if (captured.location) {
    form.set('latitude', String(captured.location.latitude));
    form.set('longitude', String(captured.location.longitude));
    if (captured.location.accuracy != null) form.set('accuracy', String(Math.round(captured.location.accuracy * 10) / 10));
    form.set('located_at', captured.location.at);
  }
  return form;
}

/**
 * Collects the evidence and hands it to the app's sender, all within CAPTURE_DEADLINE_MS. Whatever happens — refused,
 * no camera, a camera that never answers, the gateway down, the deadline — the request it precedes goes ahead: this
 * resolves either way.
 */
export function recordTransferEvidence(purpose: TransferEvidencePurpose, send: (form: FormData) => Promise<unknown>): Promise<void> {
  const run: Run = { over: false };
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => { run.over = true; resolve(); }, CAPTURE_DEADLINE_MS);
    (async () => {
      try {
        const form = transferEvidenceForm(purpose, await collectTransferEvidence(run));
        if (form && !run.over) await send(form);
      } catch {
        // Marked for staff ("Sem selfie" / "Sem localização"); the request does not wait on it.
      }
    })().finally(() => { clearTimeout(timer); run.over = true; resolve(); });
  });
}
