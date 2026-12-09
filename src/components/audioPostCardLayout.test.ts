import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Voice posts must not use the tall 4:5 photo face — height hugs the player,
 * the custom card player fills the face so `--ui-radius` clips the controls,
 * and each post gets a stable slide-palette tint (neighbouring cards differ).
 */
const CARD = readSource('src/components/PostCard.tsx');
const PLAYER = readSource('src/components/voice/VoiceNotePlayer.tsx');
const PLAYER_CSS = readSource('src/components/voice/voiceNotePlayer.css');
const TINT = readSource('src/lib/audioPostTint.ts');

describe('audio post card layout', () => {
  it('drops aspect-[4/5] for voice posts and uses a card player variant', () => {
    expect(CARD).toContain('const isAudioPost = Boolean(post.audio_url) && !videoId');
    expect(CARD).toContain('!isAudioPost && \'aspect-[4/5]\'');
    expect(CARD).toContain('variant="card"');
    expect(CARD).toContain('tint={audioFaceTint ?? undefined}');
    expect(CARD).toContain('audioFaceTint = isAudioPost ? audioPostTint(post.id)');
    expect(CARD).not.toMatch(/post\.audio_url[\s\S]{0,200}min-h-\[120px\]/);
  });

  it('VoiceNotePlayer card variant is a flush custom control strip', () => {
    expect(PLAYER).toContain("variant?: 'inline' | 'card'");
    expect(PLAYER).toContain('CardVoiceNotePlayer');
    expect(PLAYER).toContain('voice-note-player--card');
    expect(PLAYER).toContain('voice-note-player--card-tinted');
    expect(PLAYER).toContain('vnp-play');
    expect(PLAYER).toContain('vnp-mute');
    expect(PLAYER).toContain('vnp-wave');
    // Hidden element + custom controls; src attached only after play (hard gate).
    expect(PLAYER).toContain("preload={armed ? 'metadata' : 'none'}");
    expect(PLAYER).toContain('className="sr-only"');
    expect(PLAYER).toContain('el.src = resolvedSrc');
    expect(PLAYER).not.toMatch(/<audio[\s\S]{0,200}\bsrc=/);
    expect(PLAYER).not.toMatch(/<\s*audio[\s\S]{0,80}\bcontrols\b/);
  });


  it('card player CSS is edge-flush with distinct coloured controls + per-post tint', () => {
    expect(PLAYER_CSS).toContain('.voice-note-player--card');
    expect(PLAYER_CSS).toContain('.voice-note-player--card-tinted');
    expect(PLAYER_CSS).toContain('--vnp-tint-bg');
    expect(PLAYER_CSS).toContain('border-radius: 0');
    expect(PLAYER_CSS).toContain('min-height: 56px');
    expect(PLAYER_CSS).toContain('var(--color-accent');
    expect(PLAYER_CSS).toContain('var(--color-validated');
    expect(PLAYER_CSS).toContain('.vnp-play');
    expect(PLAYER_CSS).toContain('.vnp-mute');
    expect(PLAYER_CSS).toContain('.vnp-wave');
    expect(PLAYER_CSS).toContain('vnp-wave-bounce');
    expect(PLAYER_CSS).toContain('.feed-audio-face__listens');
  });

  it('tints come from a 50+ colour audio palette via the post id', () => {
    expect(TINT).toContain('AUDIO_POST_BACKGROUNDS');
    expect(TINT).toContain('AUDIO_MUTE_FILLS');
    expect(TINT).toContain('getSlidePalette');
    expect(TINT).toContain('export function audioPostTint');
    expect(TINT).toContain('export function audioMuteTint');
    expect(TINT).not.toContain('SLIDE_THEMES');
    expect(CARD).toContain('audioSpeakerTint');
    expect(CARD).toContain('--vnp-mute-bg');
    expect(PLAYER).toContain('audioMuteTint');
    expect(PLAYER_CSS).toContain('--vnp-mute-bg');
    expect(PLAYER_CSS).toContain('--vnp-mute-ink');
    // No soft glow rings on play / mute (platform: no glowing decoration).
    expect(PLAYER_CSS).not.toMatch(/\.vnp-play\s*\{[^}]*0 6px 16px/);
    expect(PLAYER_CSS).not.toMatch(/\.vnp-mute\s*\{[^}]*0 4px 12px/);
  });

  it('puts waves under play beside the centred listen line (longer scrub)', () => {
    expect(CARD).toContain('feed-audio-face');
    expect(CARD).toContain('feed-audio-face--tinted');
    expect(CARD).toContain('feed-audio-face__listens');
    expect(CARD).toContain('audioFaceTint');
    expect(CARD).toContain('audioListens');
    expect(CARD).toContain("t('audioListenedOne')");
    expect(CARD).toContain("t('audioListenedMany')");
    expect(CARD).toContain("'{count}'");
    expect(CARD).toContain('onListenCount');
    expect(CARD).not.toMatch(/feed-audio-face__listens[^>]*(absolute|inset-x-0)/);
    expect(CARD).not.toMatch(/VoiceNotePlayer[\s\S]{0,400}<p className="px-\[14px\] pb-2 pt-1\.5/);
    expect(PLAYER).toContain('vnp-lead');
    expect(PLAYER).toContain('vnp-transport');
    expect(PLAYER).toContain('reportAudioListen');
    expect(PLAYER_CSS).toContain('.vnp-lead');
    expect(PLAYER_CSS).toContain('.vnp-transport');
    expect(PLAYER_CSS).toContain('display: contents');
    expect(PLAYER_CSS).toContain('grid-row: 1 / 3');
    expect(PLAYER_CSS).toContain('grid-template-rows: subgrid');
    expect(PLAYER_CSS).toContain('.feed-audio-face .vnp-mute');
    expect(PLAYER_CSS).toContain('grid-column: 3');
    expect(PLAYER_CSS).toContain('grid-column: 2 / 4');
    expect(PLAYER_CSS).toContain('text-align: center');
    expect(PLAYER_CSS).toContain('calc(4px + var(--ui-radius');
    // Face fills the card flush — radius lives on ui-card, not on the face itself.
    expect(PLAYER_CSS).not.toMatch(/\.feed-audio-face\s*\{[^}]*border-radius:/);
  });
});


