import { prepareImageForUpload } from './imageCompression';
import { locateDevice, openFrontCamera, type DevicePosition } from './deviceCapture';

/**
 * The bank-transfer evidence, on the member's device (supabase/migrations/20261106170400_transfer_evidence.sql): just
 * before a bank-transfer request, HIMMIH TRIP records where the member is and takes a selfie — the member only allows it
 * (HIMMIH TRIP's own question, lib/permissionAsk.ts), everything else is automatic. The selfie is NEVER taken unseen:
 * the app's selfie host (src/transferEvidence/SelfieCapture.tsx) shows the camera with a 3-2-1 countdown and takes the
 * frame at the end of it, and the member may skip it. Refused, missing or failing, each part is simply left out and
 * the request goes ahead; the staff queues then say "Sem selfie" / "Sem localização".
 *
 * Framework-free and shared by immitrip.com, HIMMIH Ads and HIMMIH Business; each app sends the result to its own
 * gateway (worker/transferEvidence.ts), which measures the photo again whatever happened here.
 */

/** The reference prefix the evidence is for: the request it will be stamped into. */
export type TransferEvidencePurpose = 'HP' | 'HK' | 'HT' | 'HA' | 'HB' | 'HC';

/** A selfie in progress, handed to the app's host: it shows `stream` and calls `finish` once (null: no selfie). */
export interface SelfieSession {
  stream: MediaStream;
  finish(photo: Blob | null): void;
}

let selfieHost: ((session: SelfieSession | null) => void) | null = null;

/** Mounted once per app (src/transferEvidence/SelfieCapture.tsx). Without a host no selfie is ever taken. */
export function setSelfieHost(host: (session: SelfieSession | null) => void): () => void {
  selfieHost = host;
  return () => { if (selfieHost === host) selfieHost = null; };
}

/** What the countdown takes: a square frame of this many pixels a side at most (the server's profile is far above it). */
export const SELFIE_SIDE = 720;
/** A location fix is waited for this long at most: the request never waits on a device that cannot tell. */
const LOCATION_TIMEOUT_MS = 12_000;
/** However the host fares (a camera that never shows a frame), the selfie gives up after this long. */
const SELFIE_TIMEOUT_MS = 20_000;

export interface CapturedEvidence {
  photo: { file: Blob; name: string; takenAt: string } | null;
  location: DevicePosition | null;
}

async function takeSelfie(): Promise<CapturedEvidence['photo']> {
  const host = selfieHost;
  if (!host) return null;
  const stream = await openFrontCamera('transfer-evidence').catch(() => null);
  if (!stream) return null;
  try {
    const shot = await new Promise<Blob | null>((resolve) => {
      let done = false;
      const finish = (photo: Blob | null) => { if (!done) { done = true; clearTimeout(timer); resolve(photo); } };
      const timer = setTimeout(() => finish(null), SELFIE_TIMEOUT_MS);
      host({ stream, finish });
    });
    if (!shot) return null;
    const takenAt = new Date().toISOString();
    // Compressed on the device like every image the platform stores (AGENTS.md "Media Uploads").
    const prepared = await prepareImageForUpload(shot, 'selfie.jpg', 'standard');
    return { file: prepared.file, name: prepared.name, takenAt };
  } catch {
    return null;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    host(null);
  }
}

/** Where the member is (when allowed), then the selfie (when allowed, after the visible countdown). Never throws. */
export async function collectTransferEvidence(): Promise<CapturedEvidence> {
  const location = await locateDevice({ enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 30_000 }, 'transfer-evidence')
    .catch(() => null);
  const photo = await takeSelfie().catch(() => null);
  return { photo, location };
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
 * Collects the evidence and hands it to the app's sender. Whatever happens — refused, no camera, the gateway down — the
 * request it precedes goes ahead: this resolves either way.
 */
export async function recordTransferEvidence(purpose: TransferEvidencePurpose, send: (form: FormData) => Promise<unknown>): Promise<void> {
  try {
    const form = transferEvidenceForm(purpose, await collectTransferEvidence());
    if (form) await send(form);
  } catch {
    // Marked for staff ("Sem selfie" / "Sem localização"); the request does not wait on it.
  }
}

