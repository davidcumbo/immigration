import { useCallback, useEffect, useRef, useState } from 'react';
import { requestUserMedia } from '../lib/permissionAsk';
import {
  VOICE_NOTE_BITS_PER_SECOND,
  VOICE_NOTE_MAX_SECONDS,
  pickVoiceNoteMimeType,
  voiceNoteType,
} from '../lib/voiceNote';

export type VoiceNoteRecorder = {
  isRecording: boolean;
  isPaused: boolean;
  recordingTime: number;
  audioBlob: Blob | null;
  audioUrl: string | null;
  startRecording: () => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopRecording: () => void;
  deleteRecording: () => void;
  /** True while a MediaRecorder exists and is not yet finished. */
  hasLiveRecorder: () => boolean;
};

/**
 * Group-chat voice recorder, shared by audio posts and audio comments.
 * Mic tracks, the timer and the preview blob URL never outlive the host
 * (same release discipline as ChatGroupPage / groupVoiceNoteRelease.test.ts).
 */
export function useVoiceNoteRecorder(options?: {
  onMicrophoneError?: () => void;
}): VoiceNoteRecorder {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingSecondsRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(false);
  const onMicErrorRef = useRef(options?.onMicrophoneError);
  onMicErrorRef.current = options?.onMicrophoneError;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (!recorder) return;
      // Detach BEFORE stop(): a stop fired by cleanup must not create a blob URL nobody revokes.
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!audioUrl) return;
    return () => URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recorder.state !== 'inactive') recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
    setIsRecording(false);
    setIsPaused(false);
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const tickRecording = useCallback(() => {
    recordingSecondsRef.current += 1;
    setRecordingTime(recordingSecondsRef.current);
    if (recordingSecondsRef.current >= VOICE_NOTE_MAX_SECONDS) stopRecording();
  }, [stopRecording]);

  const startRecording = useCallback(async () => {
    let stream: MediaStream | null = null;
    try {
      stream = await requestUserMedia({ audio: true });
      // Permission prompt can outlive the host; a mic granted after leave is not kept open.
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = pickVoiceNoteMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: VOICE_NOTE_BITS_PER_SECOND,
      });
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: voiceNoteType(recorder, mimeType) });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
      };

      recorder.start();
      setIsRecording(true);
      setIsPaused(false);
      setRecordingTime(0);
      recordingSecondsRef.current = 0;
      timerRef.current = setInterval(tickRecording, 1000);
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());
      console.error('Error starting recording:', err);
      onMicErrorRef.current?.();
    }
  }, [tickRecording]);

  const pauseRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.pause();
      setIsPaused(true);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  }, []);

  const resumeRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'paused') {
      mediaRecorderRef.current.resume();
      setIsPaused(false);
      timerRef.current = setInterval(tickRecording, 1000);
    }
  }, [tickRecording]);

  const deleteRecording = useCallback(() => {
    setAudioUrl(null);
    setAudioBlob(null);
    setRecordingTime(0);
  }, []);

  const hasLiveRecorder = useCallback(() => mediaRecorderRef.current != null, []);

  return {
    isRecording,
    isPaused,
    recordingTime,
    audioBlob,
    audioUrl,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    deleteRecording,
    hasLiveRecorder,
  };
}
