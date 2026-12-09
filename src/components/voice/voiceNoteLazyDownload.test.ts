import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Owner lock: platform voice notes (posts, comments, group chat) share one
 * player. Hard proof against auto-download: the JSX <audio> must not carry src;
 * the URL is attached only after THIS viewer presses play (or own/local/already).
 * preload="none" alone is insufficient — browsers may still fetch when src exists.
 */
describe('VoiceNotePlayer — hard src gate on play', () => {
  const player = readSource('src/components/voice/VoiceNotePlayer.tsx');
  const css = readSource('src/components/voice/voiceNotePlayer.css');
  const chat = readSource('src/pages/ChatGroupPage.tsx');
  const card = readSource('src/components/PostCard.tsx');
  const comments = readSource('src/components/CommentSection.tsx');

  it('omits JSX audio src until armed; attaches via mediaSrc on play', () => {
    expect(player).toContain('const resolvedSrc = mediaSrc(src)');
    expect(player).toContain('el.src = resolvedSrc');
    expect(player).toContain("el.removeAttribute('src')");
    expect(player).toContain('pendingPlay');
    expect(player).toContain('markAudioMediaDownloaded');
    expect(player).toContain('hasAudioMediaDownloaded');
    expect(player).toContain('isLocalAudioSrc');
    expect(player).toContain('vnp-play');
    expect(player).not.toContain('ArrowDownToLine');
    expect(player).not.toContain('voice-note-lazy');
    // Hard gate: no src={…} on the <audio> element itself.
    expect(player).not.toMatch(/<audio[\s\S]{0,200}\bsrc=/);
    expect(css).not.toContain('.voice-note-lazy__dl');
  });

  it('covers every member voice surface through VoiceNotePlayer', () => {
    expect(card).toContain('<VoiceNotePlayer');
    expect(comments).toContain('<VoiceNotePlayer');
    expect(chat).toContain('<VoiceNotePlayer');
    expect(chat).toContain('isOwn={msg.isMe}');
  });
});
