import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * A voice note holds the member's microphone from the first tap until it is stopped.
 * Leaving the host while recording or paused used to keep the tracks live — the browser's
 * recording indicator stayed on with nobody looking — and every finished recording's blob URL
 * outlived the page. Release lives in `useVoiceNoteRecorder` (shared by group chat, comments,
 * audio posts); the group page must use that hook and never start its own MediaRecorder.
 */
const HOOK = readSource('src/hooks/useVoiceNoteRecorder.ts');
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const COMPONENT = PAGE.slice(PAGE.indexOf('export function ChatGroupPage()'));

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `missing: ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `missing the end of: ${start}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe('group voice notes — the microphone never outlives the page', () => {
  it('ChatGroupPage uses the shared recorder hook (no local MediaRecorder)', () => {
    expect(COMPONENT).toContain('useVoiceNoteRecorder');
    expect(COMPONENT).toContain('uploadVoiceNote');
    expect(COMPONENT).not.toContain('new MediaRecorder(');
    expect(COMPONENT).not.toContain('requestUserMedia({ audio: true })');
  });

  it('hook releases on unmount, from an effect that runs before any early return', () => {
    const hookBody = HOOK.slice(HOOK.indexOf('export function useVoiceNoteRecorder'));
    const firstReturn = hookBody.search(/^ {2}(?:if \([^\n]*\) (?:\{\n {4})?)?return\b/m);
    expect(firstReturn).toBeGreaterThan(-1);
    for (const marker of ['mountedRef.current = false;', 'return () => URL.revokeObjectURL(audioUrl);']) {
      const at = hookBody.indexOf(marker);
      expect(at, marker).toBeGreaterThan(-1);
      expect(at, marker).toBeLessThan(firstReturn);
    }
  });

  it('stops the timer, the recorder and every track, with the stop handler detached first', () => {
    const release = block(HOOK, 'mountedRef.current = false;', '}, []);');
    expect(release).toContain('clearInterval(timerRef.current)');
    expect(release).toContain('recorder.stream.getTracks().forEach((track) => track.stop());');
    const detach = release.indexOf('recorder.onstop = null;');
    const stop = release.indexOf("if (recorder.state !== 'inactive') recorder.stop();");
    expect(detach).toBeGreaterThan(-1);
    expect(stop).toBeGreaterThan(detach);
    expect(release.indexOf('recorder.stream.getTracks()')).toBeGreaterThan(stop);
  });

  it('closes a microphone that was granted after the host was left, or that the recorder could not use', () => {
    const start = block(HOOK, 'const startRecording = useCallback(async () => {', 'const pauseRecording = useCallback(() => {');
    const granted = start.indexOf('await requestUserMedia({ audio: true });');
    const check = start.indexOf('if (!mountedRef.current) {');
    expect(granted).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(granted);
    expect(start.indexOf('stream.getTracks().forEach((track) => track.stop());', check)).toBeGreaterThan(check);
    expect(start.indexOf('new MediaRecorder(stream')).toBeGreaterThan(check);
    expect(block(start, '} catch (err) {', 'onMicErrorRef.current?.()')).toContain('stream?.getTracks().forEach((track) => track.stop());');
  });

  it('revokes each preview URL once it is no longer the one shown, and on unmount', () => {
    expect(HOOK).toMatch(/useEffect\(\(\) => \{\n\s+if \(!audioUrl\) return;\n\s+return \(\) => URL\.revokeObjectURL\(audioUrl\);\n\s+\}, \[audioUrl\]\);/);
  });

  it('keeps the group chat duration and size caps in the shared module', () => {
    const caps = readSource('src/lib/voiceNote.ts');
    expect(caps).toContain('VOICE_NOTE_MAX_SECONDS = 120');
    expect(caps).toContain('VOICE_NOTE_MAX_BYTES = 2 * 1024 * 1024');
    expect(caps).toContain("uploadToR2('audios'");
  });

  it('CommentSection and CreatePostModal reuse the same hook and upload helper (no parallel stack)', () => {
    for (const file of ['src/components/CommentSection.tsx', 'src/components/CreatePostModal.tsx'] as const) {
      const src = readSource(file);
      expect(src, file).toContain('useVoiceNoteRecorder');
      expect(src, file).toContain('uploadVoiceNote');
      expect(src, file).not.toContain('new MediaRecorder(');
      expect(src, file).not.toContain("uploadToR2('audios'");
    }
  });

  it('group chat recording + preview use the shared VoiceNoteComposer strip (same as comments)', () => {
    expect(COMPONENT).toContain('<VoiceNoteComposer');
    expect(COMPONENT).toContain('audioUrl || isRecording');
    expect(COMPONENT).toContain('activeOnly');
    // Compose path must not swap in the card player while recording/previewing.
    const compose = COMPONENT.slice(
      COMPONENT.indexOf('{(audioUrl || isRecording)'),
      COMPONENT.indexOf('/* Standard Input Bar with Mic button */'),
    );
    expect(compose).toContain('<VoiceNoteComposer');
    expect(compose).not.toContain('VoiceNotePlayer');
    expect(readSource('src/components/voice/VoiceNoteComposer.tsx')).toContain('data-voice-composer');
    // Topic skin must not force inherit tint onto the shared strip buttons.
    const skin = readSource('src/pages/topicChatSkin.css');
    expect(skin).toContain('[data-voice-composer]');
    expect(skin).not.toMatch(/\.topic-composer button\s*\{\s*color:\s*inherit/);
  });

  it('Worker audio upload ceiling matches the shared client 2 MB cap', () => {
    const worker = readSource('worker/index.ts');
    expect(worker).toContain('AUDIO_UPLOAD_MAX_BYTES = 2 * 1024 * 1024');
    expect(worker).toContain('isOwnedVoiceNoteMediaUrl');
    expect(worker).toContain('/api/social/audio-post');
  });
});
