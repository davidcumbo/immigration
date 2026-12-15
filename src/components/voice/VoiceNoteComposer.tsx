import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Pause, Play, Send, Trash2 } from 'lucide-react';
import { formatVoiceNoteTime } from '../../lib/voiceNote';
import { cn } from '../../lib/utils';
import type { VoiceNoteRecorder } from '../../hooks/useVoiceNoteRecorder';

type Labels = {
  deleteRecording: string;
  sendAudio: string;
  resume: string;
  pause: string;
  finishAndListen: string;
  cancel: string;
  recordAudio: string;
};

/** Same height + capsule as `ui-input` / search lupa (inputPill.css). */
const stripClass =
  'flex h-[var(--ui-input-height,38px)] min-h-[var(--ui-input-height,38px)] max-h-[var(--ui-input-height,38px)] items-center gap-2 rounded-[var(--ui-input-radius,999px)] border border-border bg-surface-2 px-2.5 box-border';

const iconBtn =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-foreground/10';

/**
 * Recording / preview strip shared by group chat, comments and audio posts.
 * Host owns send (upload + write); this only drives the shared recorder.
 * Preview keeps the same plain pill as recording — no VoiceNotePlayer card chrome.
 */
export function VoiceNoteComposer({
  recorder,
  labels,
  isUploading = false,
  onSend,
  /** When true, show only recording/preview (no idle mic — host has its own). */
  activeOnly = false,
  /** Hide the inline play control (host already exposes play elsewhere). */
  hidePlay = false,
  onIdleMic,
  className,
}: {
  recorder: VoiceNoteRecorder;
  labels: Labels;
  isUploading?: boolean;
  onSend?: () => void;
  activeOnly?: boolean;
  hidePlay?: boolean;
  onIdleMic?: () => void;
  className?: string;
}) {
  const {
    audioUrl,
    isRecording,
    isPaused,
    recordingTime,
    deleteRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
  } = recorder;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);

  useEffect(() => {
    setPreviewPlaying(false);
    setPreviewTime(0);
    setPreviewDuration(0);
    if (!audioUrl) return;
    const el = new Audio(audioUrl);
    el.preload = 'metadata';
    audioRef.current = el;
    const onTime = () => setPreviewTime(el.currentTime || 0);
    const onMeta = () => setPreviewDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onEnded = () => setPreviewPlaying(false);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('ended', onEnded);
    return () => {
      el.pause();
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('ended', onEnded);
      audioRef.current = null;
    };
  }, [audioUrl]);

  const togglePreviewPlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(() => setPreviewPlaying(true)).catch(() => setPreviewPlaying(false));
    } else {
      el.pause();
      setPreviewPlaying(false);
    }
  };

  if (audioUrl) {
    const shown = previewPlaying || previewTime > 0
      ? formatVoiceNoteTime(Math.floor(previewTime))
      : formatVoiceNoteTime(Math.max(0, Math.floor(previewDuration || recordingTime)));
    return (
      <div data-voice-composer="preview" className={cn(stripClass, 'justify-between', className)}>
        <button
          type="button"
          onClick={() => {
            audioRef.current?.pause();
            deleteRecording();
          }}
          className={cn(iconBtn, 'text-muted-foreground hover:text-foreground')}
          title={labels.deleteRecording}
          aria-label={labels.deleteRecording}
        >
          <Trash2 size={18} />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2 pl-1">
          {!hidePlay && (
            <button
              type="button"
              onClick={togglePreviewPlay}
              className={iconBtn}
              title={previewPlaying ? labels.pause : labels.resume}
              aria-label={previewPlaying ? labels.pause : labels.resume}
            >
              {previewPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
          )}
          <span className="font-mono text-xs font-bold text-foreground tabular-nums">
            {shown}
          </span>
        </div>
        {onSend && (
          <button
            type="button"
            onClick={onSend}
            disabled={isUploading}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent font-bold text-black transition-all hover:bg-accent-hover active:scale-90 disabled:opacity-50"
            title={labels.sendAudio}
            aria-label={labels.sendAudio}
          >
            {isUploading ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          </button>
        )}
      </div>
    );
  }

  if (isRecording) {
    return (
      <div data-voice-composer="recording" className={cn(stripClass, 'justify-between', className)}>
        <div className="flex items-center gap-2 pl-1">
          <div className="h-3 w-3 animate-pulse rounded-full bg-accent" />
          <span className="font-mono text-xs font-bold text-foreground tabular-nums">
            {formatVoiceNoteTime(recordingTime)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {isPaused ? (
            <button
              type="button"
              onClick={resumeRecording}
              className={iconBtn}
              title={labels.resume}
              aria-label={labels.resume}
            >
              <Play size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={pauseRecording}
              className={iconBtn}
              title={labels.pause}
              aria-label={labels.pause}
            >
              <Pause size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 text-accent transition-colors hover:bg-accent/25"
            title={labels.finishAndListen}
            aria-label={labels.finishAndListen}
          >
            <Check size={18} strokeWidth={2.75} />
          </button>
        </div>
      </div>
    );
  }

  if (activeOnly) return null;

  return (
    <button
      type="button"
      onClick={onIdleMic}
      className={cn('rounded-full p-2 text-muted-foreground transition-colors hover:bg-foreground/10', className)}
      title={labels.recordAudio}
      aria-label={labels.recordAudio}
    >
      <Mic size={18} />
    </button>
  );
}
