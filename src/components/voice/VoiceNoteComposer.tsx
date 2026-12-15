import React from 'react';
import { Check, Loader2, Mic, Pause, Play, Send, Trash2 } from 'lucide-react';
import { formatVoiceNoteTime } from '../../lib/voiceNote';
import { cn } from '../../lib/utils';
import { VoiceNotePlayer } from './VoiceNotePlayer';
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

/**
 * Recording / preview strip shared by group chat, comments and audio posts.
 * Host owns send (upload + write); this only drives the shared recorder.
 * Recording strip matches the comment input pill; trash only after stop (preview).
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

  if (audioUrl) {
    return (
      <div className={cn(stripClass, 'justify-between', className)}>
        <button
          type="button"
          onClick={deleteRecording}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          title={labels.deleteRecording}
          aria-label={labels.deleteRecording}
        >
          <Trash2 size={18} />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <VoiceNotePlayer src={audioUrl} isOwn hidePlay={hidePlay} />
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
      <div className={cn(stripClass, 'justify-between', className)}>
        <div className="flex items-center gap-2 pl-1">
          <div className="h-3 w-3 animate-pulse rounded-full bg-accent" />
          <span className="font-mono text-xs font-bold text-foreground">
            {formatVoiceNoteTime(recordingTime)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {isPaused ? (
            <button
              type="button"
              onClick={resumeRecording}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-foreground/10"
              title={labels.resume}
              aria-label={labels.resume}
            >
              <Play size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={pauseRecording}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-background text-foreground transition-colors hover:bg-foreground/10"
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
