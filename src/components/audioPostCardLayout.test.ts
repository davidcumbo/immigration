import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Voice posts must not use the tall 4:5 photo face — height hugs the player,
 * and the player fills the card so `--ui-radius` clips the controls.
 */
const CARD = readSource('src/components/PostCard.tsx');
const PLAYER = readSource('src/components/voice/VoiceNotePlayer.tsx');
const SURFACE = readSource('src/components/ui/surface.css');

describe('audio post card layout', () => {
  it('drops aspect-[4/5] for voice posts and uses a card player variant', () => {
    expect(CARD).toContain('const isAudioPost = Boolean(post.audio_url) && !videoId');
    expect(CARD).toContain('!isAudioPost && \'aspect-[4/5]\'');
    expect(CARD).toContain('variant="card"');
    expect(CARD).not.toMatch(/post\.audio_url[\s\S]{0,200}min-h-\[120px\]/);
  });

  it('VoiceNotePlayer card variant is full-bleed', () => {
    expect(PLAYER).toContain("variant?: 'inline' | 'card'");
    expect(PLAYER).toContain('voice-note-player--card');
    expect(PLAYER).toContain('h-12 w-full max-w-none');
  });

  it('surface.css lets the feed card radius clip the player', () => {
    expect(SURFACE).toContain('audio.voice-note-player--card');
    expect(SURFACE).toContain('border-radius: 0');
    expect(SURFACE).toContain('height: 48px');
  });
});
