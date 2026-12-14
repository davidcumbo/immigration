import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { mediaSrc } from '../../lib/platform';
import { reportAudioListen } from '../../lib/postAudioListen';
import {
  hasAudioMediaDownloaded,
  isLocalAudioSrc,
  markAudioMediaDownloaded,
} from '../../lib/audioMediaDownload';
import { formatVoiceNoteTime } from '../../lib/voiceNote';
import { cn } from '../../lib/utils';
import { audioMuteTint } from '../../lib/audioPostTint';
import type { SlidePalette } from '../../lib/slideThemes';
import './voiceNotePlayer.css';

/**
 * Voice note UI always looks like the normal player (play, scrub, mute).
 * The `<audio>` element has NO src until THIS viewer presses play (or the
 * clip is own / local / already played on this device). preload alone is not
 * a hard gate — browsers may still hit the network when src is present.
 */
export function VoiceNotePlayer({
  src,
  className,
  /** Feed post: full-bleed custom controls clipped by the card radius. */
  variant = 'inline',
  /** Optional slide-palette face so neighbouring voice posts differ in colour. */
  tint,
  /** Voice post id — first play records a unique listen via the Worker. */
  postId,
  /** Server listen total after a successful record (optimistic UI in the card). */
  onListenCount,
  /** Own message / recording — attach media immediately. */
  isOwn = false,
  /** Hide the play control when the host already exposes play elsewhere. */
  hidePlay = false,
  'aria-label': ariaLabel,
}: {
  src: string;
  className?: string;
  variant?: 'inline' | 'card';
  tint?: SlidePalette;
  postId?: string;
  onListenCount?: (listens: number) => void;
  isOwn?: boolean;
  hidePlay?: boolean;
  'aria-label'?: string;
}) {
  return (
    <CardVoiceNotePlayer
      src={src}
      tint={tint}
      postId={postId}
      onListenCount={onListenCount}
      className={cn(variant === 'inline' && 'voice-note-player--inline', className)}
      aria-label={ariaLabel}
      isOwn={isOwn}
      compact={variant === 'inline'}
      hidePlay={hidePlay}
    />
  );
}

/**
 * Card face player: flush to the `feed-post-face` edges (no native inset pill),
 * coloured controls so play / scrub / mute read as distinct, eye-catching actions.
 */
function CardVoiceNotePlayer({
  src,
  tint,
  postId,
  onListenCount,
  className,
  isOwn = false,
  compact = false,
  hidePlay = false,
  'aria-label': ariaLabel,
}: {
  src: string;
  tint?: SlidePalette;
  postId?: string;
  onListenCount?: (listens: number) => void;
  className?: string;
  isOwn?: boolean;
  compact?: boolean;
  hidePlay?: boolean;
  'aria-label'?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const listenSent = useRef(false);
  const pendingPlay = useRef(false);
  const resolvedSrc = mediaSrc(src);
  const skipDefer = isOwn || isLocalAudioSrc(src) || hasAudioMediaDownloaded(src);
  const [armed, setArmed] = useState(skipDefer);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);

  // Hard gate: attach / detach the network URL on the element. JSX never carries
  // src until armed — preload="none" with src set is NOT enough (browsers still fetch).
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (armed) {
      if (el.getAttribute('src') !== resolvedSrc) {
        el.src = resolvedSrc;
        el.load();
      }
      if (pendingPlay.current) {
        pendingPlay.current = false;
        void el.play().catch(() => setPlaying(false));
      }
      return;
    }
    if (el.getAttribute('src')) {
      el.removeAttribute('src');
      el.load();
    }
  }, [armed, resolvedSrc]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrent(el.currentTime || 0);
    const onMeta = () => setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onPlay = () => {
      setPlaying(true);
      markAudioMediaDownloaded(src);
      if (!postId || listenSent.current) return;
      listenSent.current = true;
      void reportAudioListen(postId).then((listens) => {
        if (typeof listens === 'number') onListenCount?.(listens);
      });
    };
    const onPause = () => setPlaying(false);
    const onEnded = () => {
      setPlaying(false);
      setCurrent(0);
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
    };
  }, [src, postId, onListenCount, armed]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (!armed) {
      markAudioMediaDownloaded(src);
      pendingPlay.current = true;
      setArmed(true);
      return;
    }
    if (el.paused) {
      markAudioMediaDownloaded(src);
      void el.play().catch(() => setPlaying(false));
    } else {
      el.pause();
    }
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  const seek = (value: number) => {
    const el = audioRef.current;
    if (!el || !armed) return;
    el.currentTime = value;
    setCurrent(value);
  };

  const total = duration > 0 ? duration : 0;
  const remaining = Math.max(0, total - current);
  const progress = total > 0 ? (current / total) * 100 : 0;

  return (
    <div
      className={cn(
        'voice-note-player--card',
        compact && 'voice-note-player--card-compact',
        tint && 'voice-note-player--card-tinted',
        playing && 'voice-note-player--card-playing',
        className,
      )}
      style={(() => {
        if (!tint && !postId) return undefined;
        const mute = postId ? audioMuteTint(postId) : null;
        return {
          ...(tint
            ? {
                ['--vnp-tint-bg' as string]: tint.background,
                ['--vnp-tint-ink' as string]: tint.text,
                ['--vnp-tint-muted' as string]: tint.muted,
                ['--vnp-tint-fill' as string]: tint.fill,
              }
            : null),
          ...(mute
            ? {
                ['--vnp-mute-bg' as string]: mute.background,
                ['--vnp-mute-ink' as string]: mute.text,
              }
            : null),
        } as React.CSSProperties;
      })()}
      role="group"
      aria-label={ariaLabel}
    >
      {/* Lead column: play on top, waves under it — frees the scrub row width.
          Audio lives here so feed-audio-face `display: contents` does not
          drop an extra grid item from the sr-only element. */}
      <div className={cn('vnp-lead', hidePlay && 'vnp-lead--no-play')}>
        <audio
          ref={audioRef}
          preload={armed ? 'metadata' : 'none'}
          className="sr-only"
        />
        {!hidePlay && (
          <button
            type="button"
            className="vnp-play"
            onClick={(event) => {
              event.stopPropagation();
              togglePlay();
            }}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
          </button>
        )}
        <div className="vnp-wave" aria-hidden="true">
          <span /><span /><span /><span /><span /><span /><span />
        </div>
      </div>
      <div className="vnp-transport">
        <span className="vnp-time vnp-time--now">
          {formatVoiceNoteTime(Math.floor(current))}
        </span>
        <label className="vnp-scrub">
          <span className="sr-only">Position</span>
          <input
            type="range"
            min={0}
            max={total || 0}
            step={0.01}
            value={Math.min(current, total || 0)}
            disabled={!armed || total <= 0}
            onChange={(e) => seek(Number(e.target.value))}
            style={{ '--vnp-progress': `${progress}%` } as React.CSSProperties}
          />
        </label>
        <span className="vnp-time vnp-time--left">
          -{formatVoiceNoteTime(Math.floor(remaining))}
        </span>
      </div>
      {/* Sibling of the transport so the feed face can sit it on the listen row. */}
      <button
        type="button"
        className={cn('vnp-mute', muted && 'vnp-mute--off')}
        onClick={(event) => {
          event.stopPropagation();
          toggleMute();
        }}
        aria-label={muted ? 'Unmute' : 'Mute'}
        aria-pressed={muted}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
    </div>
  );
}
