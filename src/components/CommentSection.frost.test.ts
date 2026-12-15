import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Comment sheet — media frost', () => {
  it('uses the same Paths profile liquid glass, not a 70% black plate', () => {
    const source = readSource('src/components/CommentSection.tsx');
    expect(source).toContain('media-frost-scrim');
    expect(source).toContain('media-frost-panel');
    expect(source).toContain('ui-liquid--dark');
    expect(source).toContain('ui-liquid-dialog');
    expect(source).not.toMatch(/className="[^"]*bg-black\/70/);
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toContain(':is(.short-path-panel, .media-frost-panel).ui-liquid-dialog');
    expect(surface).toContain(':is(.short-path-scrim, .media-frost-scrim)');
    expect(surface).toContain('background-color: var(--lg-scrim)');
    expect(surface).toContain('--color-surface-2: #3a3a3c');
    expect(surface).toContain('--color-input: #3a3a3c');
    expect(surface).toContain('--color-foreground: #ffffff');
    expect(surface).toContain('--lg-veil: rgba(22, 22, 24, 0.78)');
    expect(surface).toContain('input.ui-input, textarea.ui-input');
    expect(surface).toContain('a.comment-author-name');
    expect(surface).toMatch(/a\.comment-author-name \{[^}]*font-weight: 700/);
    expect(surface).toContain('a.text-mention');
    expect(surface).toContain('a.text-blog-mention');
    expect(source).toContain('comment-author-name');
    // List rows keep author avatars; the compose foot does not show the viewer avatar.
    expect(source).toContain('comment.author.avatar_url');
    expect(source).toContain('Composer has no viewer avatar');
    expect(source).not.toMatch(/Avatar src=\{profile\?\.avatar_url\}/);
    // Mic stays hidden until empty send reveals it (group-chat audioReady pattern).
    expect(source).toContain('audioReady');
    expect(source).toContain('showComposeAudio');
    expect(source).not.toContain('onIdleMic');
    // Quick-reaction emoji row is centred above the compose field.
    expect(source).toMatch(/justify-center gap-1 overflow-x-auto[\s\S]*?QUICK_REACTIONS\.map/);
    // Sheet portals to body; list scrollport keeps pans (Shorts snap must not steal them).
    expect(source).toContain('createPortal');
    expect(source).toContain('overscroll-contain');
    expect(source).toContain('WebkitOverflowScrolling');
    // comment_mentions adds a comments↔profiles path; bare profiles(...) → PGRST201 / empty sheet.
    expect(source).toContain('profiles!comments_author_id_fkey');
    expect(source).not.toContain('turismo_journey_comments');
  });
});

