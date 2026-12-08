import { describe, expect, it } from 'vitest';
import {
  VOICE_NOTE_BITS_PER_SECOND,
  VOICE_NOTE_MAX_BYTES,
  VOICE_NOTE_MAX_SECONDS,
  formatVoiceNoteTime,
  isOwnedVoiceNoteMediaUrl,
  voiceNoteExtension,
  voiceNoteType,
} from './voiceNote';

describe('voiceNote — shared group-chat caps', () => {
  it('keeps the group chat ceilings (120s / 32kbps / 2MB)', () => {
    expect(VOICE_NOTE_MAX_SECONDS).toBe(120);
    expect(VOICE_NOTE_BITS_PER_SECOND).toBe(32_000);
    expect(VOICE_NOTE_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  it('formats the recording clock like the group composer', () => {
    expect(formatVoiceNoteTime(0)).toBe('0:00');
    expect(formatVoiceNoteTime(65)).toBe('1:05');
    expect(formatVoiceNoteTime(120)).toBe('2:00');
  });

  it('maps blob types to the upload filename extension', () => {
    expect(voiceNoteExtension('audio/mp4')).toBe('m4a');
    expect(voiceNoteExtension('audio/webm')).toBe('webm');
    expect(voiceNoteExtension('audio/ogg')).toBe('ogg');
    expect(voiceNoteExtension('audio/mystery')).toBe('webm');
  });

  it('strips codec parameters from the recorder mime type', () => {
    const fake = { mimeType: 'audio/webm;codecs=opus' } as MediaRecorder;
    expect(voiceNoteType(fake, 'audio/ogg')).toBe('audio/webm');
    expect(voiceNoteType({ mimeType: '' } as MediaRecorder, 'audio/mp4')).toBe('audio/mp4');
  });

  it('accepts only /media/audios/{userId}/… owned by the member', () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    expect(isOwnedVoiceNoteMediaUrl(`/media/audios/${userId}/a.webm`, userId)).toBe(true);
    expect(isOwnedVoiceNoteMediaUrl(`/media/audios/${userId}/a%20b.m4a`, userId)).toBe(true);
    expect(isOwnedVoiceNoteMediaUrl(`/media/audios/other/a.webm`, userId)).toBe(false);
    expect(isOwnedVoiceNoteMediaUrl(`/media/shorts/${userId}/a.webm`, userId)).toBe(false);
    expect(isOwnedVoiceNoteMediaUrl(`/media/audios/${userId}/../x.webm`, userId)).toBe(false);
    expect(isOwnedVoiceNoteMediaUrl('https://evil.example/a.webm', userId)).toBe(false);
  });
});
