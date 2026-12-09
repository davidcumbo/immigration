import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock: voice posts / audio comments / chat voice notes never auto-fetch.
 * Full bytes load only after THIS viewer taps (local to the device). Playback
 * internals stay in VoiceNotePlayer — we only gate when it mounts.
 */
describe('VoiceNotePlayer — manual audio download', () => {
  const player = readSource('src/components/voice/VoiceNotePlayer.tsx');
  const css = readSource('src/components/voice/voiceNotePlayer.css');
  const chat = readSource('src/pages/ChatGroupPage.tsx');
  const card = readSource('src/components/PostCard.tsx');
  const comments = readSource('src/components/CommentSection.tsx');

  it('gates mounting behind per-device download memory', () => {
    expect(player).toContain('hasAudioMediaDownloaded');
    expect(player).toContain('markAudioMediaDownloaded');
    expect(player).toContain('isLocalAudioSrc');
    expect(player).toContain('voice-note-lazy');
    expect(player).toContain('CardVoiceNotePlayer');
    expect(css).toContain('.voice-note-lazy__dl');
  });

  it('keeps posts, comments and chat on VoiceNotePlayer (one gate)', () => {
    expect(card).toContain('<VoiceNotePlayer');
    expect(comments).toContain('<VoiceNotePlayer');
    expect(chat).toContain('<VoiceNotePlayer');
    expect(chat).toContain('isOwn={msg.isMe}');
  });
});
