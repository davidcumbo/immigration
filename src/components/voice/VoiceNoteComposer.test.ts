import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('VoiceNoteComposer — comment-input pill + no trash while recording', () => {
  it('recording/preview strip matches ui-input height and capsule', () => {
    const source = readSource('src/components/voice/VoiceNoteComposer.tsx');
    expect(source).toContain('--ui-input-height,38px');
    expect(source).toContain('--ui-input-radius,999px');
    expect(source).not.toMatch(/rounded-xl p-2\.5/);
  });

  it('hides eliminate/cancel trash while recording (trash only after stop/preview)', () => {
    const source = readSource('src/components/voice/VoiceNoteComposer.tsx');
    const recordingBlock = source.slice(
      source.indexOf('if (isRecording)'),
      source.indexOf('if (activeOnly)'),
    );
    expect(recordingBlock).toContain('finishAndListen');
    expect(recordingBlock).not.toContain('Trash2');
    expect(recordingBlock).not.toContain('deleteRecording');
    expect(recordingBlock).not.toContain('labels.cancel');
    // Finish uses a check (✓), not a stop square.
    expect(recordingBlock).toContain('<Check');
    expect(recordingBlock).not.toContain('Square');
    // Preview (audioUrl) still offers delete.
    const previewBlock = source.slice(
      source.indexOf('if (audioUrl)'),
      source.indexOf('if (isRecording)'),
    );
    expect(previewBlock).toContain('Trash2');
    expect(previewBlock).toContain('deleteRecording');
  });

  it('keeps preview on the same plain pill — no VoiceNotePlayer card chrome', () => {
    const source = readSource('src/components/voice/VoiceNoteComposer.tsx');
    expect(source).not.toMatch(/from ['"].*VoiceNotePlayer['"]/);
    expect(source).not.toMatch(/<\s*VoiceNotePlayer\b/);
    expect(source).toContain('stripClass');
    expect(source).toContain('data-voice-composer="recording"');
    expect(source).toContain('data-voice-composer="preview"');
    // Same capsule class for both preview and recording branches.
    expect(source.match(/cn\(stripClass/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
