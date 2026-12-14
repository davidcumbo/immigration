import React from 'react';
import { Loader2, Mic, Pause, Play, Send, Square, Trash2 } from 'lucide-react';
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

/**
 * Recording / preview strip shared by group chat, comments and audio posts.
 * Host owns send (upload + write); this only drives the shared recorder.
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
      <div className={cn('flex items-center gap-3 bg-surface-2 rounded-xl p-2.5 border border-border', className)}>
        <button
          type="button"
          onClick={deleteRecording}
          className="p-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
          title={labels.deleteRecording}
          aria-label={labels.deleteRecording}
        >
          <Trash2 size={18} />
        </button>
        <div className="flex-1 flex items-center gap-2 min-w-0">
          <VoiceNotePlayer src={audioUrl} isOwn hidePlay={hidePlay} />
        </div>
        {onSend && (
          <button
            type="button"
            onClick={onSend}
            disabled={isUploading}
            className="p-2.5 bg-accent hover:bg-accent-hover disabled:opacity-50 text-black font-bold rounded-full transition-all active:scale-90 flex items-center justify-center shrink-0"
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
      <div className={cn('flex items-center justify-between gap-3 bg-surface-2 rounded-xl p-2.5 border border-border', className)}>
        <div className="flex items-center gap-2 pl-2">
          <div className="w-3 h-3 rounded-full bg-accent animate-pulse" />
          <span className="text-xs font-mono font-bold text-foreground">
            {formatVoiceNoteTime(recordingTime)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isPaused ? (
            <button
              type="button"
              onClick={resumeRecording}
              className="p-2 bg-background hover:bg-foreground/10 text-foreground rounded-full transition-colors"
              title={labels.resume}
              aria-label={labels.resume}
            >
              <Play size={18} />
            </button>
          ) : (
            <button
              type="button"
              onClick={pauseRecording}
              className="p-2 bg-background hover:bg-foreground/10 text-foreground rounded-full transition-colors"
              title={labels.pause}
              aria-label={labels.pause}
            >
              <Pause size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={stopRecording}
            className="p-2 bg-accent/15 hover:bg-accent/25 text-accent rounded-full transition-colors"
            title={labels.finishAndListen}
            aria-label={labels.finishAndListen}
          >
            <Square size={18} />
          </button>
          <button
            type="button"
            onClick={() => {
              stopRecording();
              deleteRecording();
            }}
            className="p-2 text-muted-foreground hover:text-foreground hover:bg-foreground/10 rounded-full transition-colors"
            title={labels.cancel}
            aria-label={labels.cancel}
          >
            <Trash2 size={18} />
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
      className={cn('p-2 rounded-full text-muted-foreground hover:bg-foreground/10 transition-colors', className)}
      title={labels.recordAudio}
      aria-label={labels.recordAudio}
    >
      <Mic size={18} />
    </button>
  );
}
