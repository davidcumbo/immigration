import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock: voice UI always looks like the normal player (play, not download).
 * Network load is deferred with preload="none" until THIS viewer presses play
 * (own / local / already-on-device stay eager).
 */
describe('VoiceNotePlayer — load on play', () => {
  const player = readSource('src/components/voice/VoiceNotePlayer.tsx');
  const css = readSource('src/components/voice/voiceNotePlayer.css');
  const chat = readSource('src/pages/ChatGroupPage.tsx');
  const card = readSource('src/components/PostCard.tsx');
  const comments = readSource('src/components/CommentSection.tsx');

  it('keeps the normal play UI and defers fetch with preload none', () => {
    expect(player).toContain('hasAudioMediaDownloaded');
    expect(player).toContain('markAudioMediaDownloaded');
    expect(player).toContain('isLocalAudioSrc');
    expect(player).toContain('CardVoiceNotePlayer');
    expect(player).toContain('const resolvedSrc = mediaSrc(src)');
    expect(player).toContain("preload={eager ? 'metadata' : 'none'}");
    expect(player).toContain('src={resolvedSrc}');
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
