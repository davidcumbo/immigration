import { describe, expect, it, vi } from 'vitest';
import { classifyFromTranscript, transcribeShortAudio, WHISPER_MODEL } from './whisperTranscript';

describe('whisperTranscript', () => {
  it('returns Whisper text and classifies visto/AIMA/Portugal from transcript with AI_calls=0 (Level 2)', async () => {
    const ai = {
      run: vi.fn(async () => ({ text: 'visto, AIMA, Portugal' })),
    };
    const audio = new Uint8Array([1, 2, 3]);
    const whispered = await transcribeShortAudio(ai, audio);
    expect(whispered.ok).toBe(true);
    expect(whispered.model).toBe(WHISPER_MODEL);
    expect(whispered.transcript.toLowerCase()).toContain('visto');
    expect(ai.run).toHaveBeenCalledWith(WHISPER_MODEL, expect.objectContaining({ audio: [1, 2, 3] }));

    const classified = classifyFromTranscript('', whispered.transcript);
    expect(classified.level).toBe(2);
    expect(classified.needsAi).toBe(false);
    expect(classified.topics).toEqual(expect.arrayContaining(['visto']));
  });

  it('fails open when AI is missing', async () => {
    const whispered = await transcribeShortAudio(null, new Uint8Array([9]));
    expect(whispered.ok).toBe(false);
    expect(whispered.transcript).toBe('');
  });
});
