import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { mediaSrc } from '../../lib/platform';
import { reportAudioListen } from '../../lib/postAudioListen';
import {
  hasAudioMediaDownloaded,
  isLocalAudioSrc,
  markAudioMediaDownloaded,
} from '../../lib/audioMediaDownload';
import { formatVoiceNoteTime } from '../../lib/voiceNote';
import { cn } from '../../lib/utils';
import type { SlidePalette } from '../../lib/slideThemes';
import './voiceNotePlayer.css';

/**
 * Thin playback for a voice note URL. The player itself is unchanged; we only
 * gate mounting it until THIS viewer taps download (capacity: do not auto-pull
 * every voice object for every active member). Local blob previews and own
 * sends skip the gate.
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
  /** Own message / recording — reveal without a download tap. */
  isOwn = false,
  'aria-label': ariaLabel,
}: {
  src: string;
  className?: string;
  variant?: 'inline' | 'card';
  tint?: SlidePalette;
  postId?: string;
  onListenCount?: (listens: number) => void;
  isOwn?: boolean;
  'aria-label'?: string;
}) {
  const { t } = useLanguage();
  const skipGate = isOwn || isLocalAudioSrc(src) || hasAudioMediaDownloaded(src);
  const [revealed, setRevealed] = useState(skipGate);

  const reveal = useCallback(() => {
    markAudioMediaDownloaded(src);
    setRevealed(true);
  }, [src]);

  if (!revealed) {
    return (
      <button
        type="button"
        className={cn(
          'voice-note-lazy',
          variant === 'card' ? 'voice-note-lazy--card' : 'voice-note-lazy--inline',
          className,
        )}
        style={
          tint
            ? ({
                ['--vnp-tint-bg' as string]: tint.background,
                ['--vnp-tint-ink' as string]: tint.text,
              } as React.CSSProperties)
            : undefined
        }
        aria-label={t('downloadImage') || 'Download'}
        onClick={(event) => {
          event.stopPropagation();
          reveal();
        }}
      >
        <span className="voice-note-lazy__dl" aria-hidden="true">
          <ArrowDownToLine />
        </span>
        <span className="voice-note-lazy__label">
          {t('catAudio') || 'Áudio'}
        </span>
      </button>
    );
  }

  if (variant === 'card') {
    return (
      <CardVoiceNotePlayer
        src={src}
        tint={tint}
        postId={postId}
        onListenCount={onListenCount}
        className={className}
        aria-label={ariaLabel}
      />
    );
  }

  return (
    <audio
      src={mediaSrc(src)}
      controls
      preload="metadata"
      className={cn('h-8 w-full max-w-[260px]', className)}
      aria-label={ariaLabel}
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
  'aria-label': ariaLabel,
}: {
  src: string;
  tint?: SlidePalette;
  postId?: string;
  onListenCount?: (listens: number) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const listenSent = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrent(el.currentTime || 0);
    const onMeta = () => setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onPlay = () => {
      setPlaying(true);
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
  }, [src, postId, onListenCount]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  const toggleMute = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setMuted(el.muted);
  };

  const seek = (value: number) => {
    const el = audioRef.current;
    if (!el) return;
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
        tint && 'voice-note-player--card-tinted',
        playing && 'voice-note-player--card-playing',
        className,
      )}
      style={
        tint
          ? ({
              ['--vnp-tint-bg' as string]: tint.background,
              ['--vnp-tint-ink' as string]: tint.text,
              ['--vnp-tint-muted' as string]: tint.muted,
              ['--vnp-tint-fill' as string]: tint.fill,
            } as React.CSSProperties)
          : undefined
      }
      role="group"
      aria-label={ariaLabel}
    >
      <audio ref={audioRef} src={mediaSrc(src)} preload="metadata" className="sr-only" />
      <button
        type="button"
        className="vnp-play"
        onClick={togglePlay}
        aria-label={playing ? 'Pause' : 'Play'}
      >
        {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="vnp-wave" aria-hidden="true">
        <span /><span /><span /><span /><span /><span /><span />
      </div>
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
          disabled={total <= 0}
          onChange={(e) => seek(Number(e.target.value))}
          style={{ '--vnp-progress': `${progress}%` } as React.CSSProperties}
        />
      </label>
      <span className="vnp-time vnp-time--left">
        -{formatVoiceNoteTime(Math.floor(remaining))}
      </span>
      <button
        type="button"
        className={cn('vnp-mute', muted && 'vnp-mute--off')}
        onClick={toggleMute}
        aria-label={muted ? 'Unmute' : 'Mute'}
        aria-pressed={muted}
      >
        {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
    </div>
  );
}
