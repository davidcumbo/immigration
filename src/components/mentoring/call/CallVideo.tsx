import React, { useEffect, useRef } from 'react';
import { cn } from '../../../lib/utils';

/** What a participant (the other party, or this device's own) offers a <video> element. */
interface VideoSource {
  registerVideoElement(element: HTMLVideoElement): void;
  deregisterVideoElement(element?: HTMLVideoElement): void;
}

const VIDEO_CLASS = 'pointer-events-none absolute inset-0 h-full w-full bg-transparent';

/**
 * A participant's camera. The SDK owns the element's stream once registered — it puts the track
 * in and swaps it when the camera changes — so this only registers on mount and lets go on
 * unmount. Muted: the sound is the call's one audio player (useRemoteAudio), never a video's.
 * `mirror` is for this device's own front camera, which people expect to see as in a mirror.
 */
export function ParticipantVideo({ source, mirror = false, className }: { source: VideoSource; mirror?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    source.registerVideoElement(element);
    return () => source.deregisterVideoElement(element);
  }, [source]);
  return <video ref={ref} autoPlay playsInline muted className={cn(VIDEO_CLASS, 'object-cover', mirror && '-scale-x-100', className)} />;
}

/**
 * A shared screen: drawn whole (object-contain, never cropped — a cut-off slide or form is
 * useless), from its track directly, since the SDK has no element registration for it.
 */
export function TrackVideo({ track, className }: { track: MediaStreamTrack; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    element.srcObject = new MediaStream([track]);
    void element.play().catch(() => undefined);
    return () => {
      element.srcObject = null;
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className={cn(VIDEO_CLASS, 'object-contain', className)} />;
}
