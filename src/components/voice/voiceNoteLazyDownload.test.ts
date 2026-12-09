import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock: voice posts / audio comments / chat voice notes never auto-fetch.
 * The UI always looks like the normal player; full bytes load only when THIS
 * viewer presses play (remembered per device). No separate download surface.
 */
describe('VoiceNotePlayer — load on play', () => {
  const player = readSource('src/components/voice/VoiceNotePlayer.tsx');
  const css = readSource('src/components/voice/voiceNotePlayer.css');
  const chat = readSource('src/pages/ChatGroupPage.tsx');
  const card = readSource('src/components/PostCard.tsx');
  const comments = readSource('src/components/CommentSection.tsx');

  it('keeps the normal play UI and defers mediaSrc until armed', () => {
    expect(player).toContain('hasAudioMediaDownloaded');
    expect(player).toContain('markAudioMediaDownloaded');
    expect(player).toContain('isLocalAudioSrc');
    expect(player).toContain('CardVoiceNotePlayer');
    expect(player).toContain("preload={armed ? 'metadata' : 'none'}");
    expect(player).toContain('src={armed ? mediaSrc(src) : undefined}');
    expect(player).toContain('vnp-play');
    expect(player).not.toContain('ArrowDownToLine');
    expect(player).not.toContain('voice-note-lazy');
    expect(css).not.toContain('.voice-note-lazy__dl');
  });

  it('keeps posts, comments and chat on VoiceNotePlayer (one gate)', () => {
    expect(card).toContain('<VoiceNotePlayer');
    expect(comments).toContain('<VoiceNotePlayer');
    expect(chat).toContain('<VoiceNotePlayer');
    expect(chat).toContain('isOwn={msg.isMe}');
  });
});
