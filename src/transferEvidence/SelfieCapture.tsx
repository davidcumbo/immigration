import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { captureSquareFrame } from '../lib/deviceCapture';
import { SELFIE_SIDE, setLocationNoticeHost, setSelfieHost, type SelfieSession } from '../lib/transferEvidenceCapture';
import './transferEvidence.css';

/** The words each app brings (its own dictionary); `countdown` has "{n}" for the seconds left. */
export interface SelfieWords {
  title: string;
  body: string;
  countdown: string;
  skip: string;
  /** "The device location is recorded with this request": on the card, and alone when there is no card. */
  locationNote: string;
}

/** How long the location notice stays when no selfie card is shown. */
const NOTICE_MS = 4000;

/**
 * The bank-transfer selfie, seen (lib/transferEvidenceCapture.ts): once the member allowed the camera, a small preview of
 * it with a 3-2-1 countdown, and the frame is taken at the end — no shutter button, never unseen. "Agora não" skips it.
 * The card also says the device location is recorded; when the camera was refused or is absent, a brief notice says
 * it instead, so a remembered location permission is never silent. Mounted once per app (immitrip.com, HIMMIH Ads,
 * HIMMIH Business), each with its own words. React and CSS only.
 */
export function SelfieCaptureHost({ words }: { words: SelfieWords }) {
  const [session, setSession] = useState<SelfieSession | null>(null);
  const [notice, setNotice] = useState(0);
  useEffect(() => setSelfieHost(setSession), []);
  useEffect(() => setLocationNoticeHost(() => setNotice(Date.now())), []);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(0), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  if (typeof document === 'undefined') return null;
  if (session) return createPortal(<SelfieCountdown session={session} words={words} />, document.body);
  if (notice) {
    return createPortal(
      <div className="te-selfie" data-testid="transfer-location-notice">
        <div className="te-selfie-card te-selfie-card--note" role="status">
          <p className="te-selfie-note">{words.locationNote}</p>
        </div>
      </div>,
      document.body,
    );
  }
  return null;
}

const SECONDS = 3;

function SelfieCountdown({ session, words }: { session: SelfieSession; words: SelfieWords }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = session.stream;
    // The countdown starts when the member can see themselves, not before.
    const start = () => setLeft((current) => current ?? SECONDS);
    video.addEventListener('loadeddata', start);
    void video.play().catch(() => undefined);
    if (video.readyState >= 2) start();
    return () => video.removeEventListener('loadeddata', start);
  }, [session]);

  useEffect(() => {
    if (left === null) return;
    if (left > 0) {
      const timer = setTimeout(() => setLeft(left - 1), 1000);
      return () => clearTimeout(timer);
    }
    const video = videoRef.current;
    void (video ? captureSquareFrame(video, SELFIE_SIDE, 0.88) : Promise.resolve(null)).then(
      (photo) => session.finish(photo),
      () => session.finish(null),
    );
    return undefined;
  }, [left, session]);

  return (
    <div className="te-selfie" role="dialog" aria-modal="false" aria-labelledby="te-selfie-title" data-testid="transfer-selfie">
      <div className="te-selfie-card">
        <div className="te-selfie-frame">
          <video ref={videoRef} className="te-selfie-video" playsInline muted autoPlay />
          {left !== null && left > 0 && <span className="te-selfie-count" aria-hidden="true">{left}</span>}
        </div>
        <div className="te-selfie-text">
          <p id="te-selfie-title" className="te-selfie-title">{words.title}</p>
          <p className="te-selfie-body">{words.body}</p>
          <p className="te-selfie-note">{words.locationNote}</p>
          <p className="te-selfie-status" role="status">{left !== null && left > 0 ? words.countdown.replace('{n}', String(left)) : ' '}</p>
          <button type="button" className="te-btn" onClick={() => session.finish(null)}>{words.skip}</button>
        </div>
      </div>
    </div>
  );
}
