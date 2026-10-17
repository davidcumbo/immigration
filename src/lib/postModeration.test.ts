import { describe, expect, it } from 'vitest';
import { moderationNoteOf, pendingModerationNote, POST_MODERATION_SELECT } from './postModeration';
import { readSource } from '../test/readSource';

describe('moderationNoteOf', () => {
  it('reads the note from the embed as an object or as a one-element array', () => {
    expect(moderationNoteOf({ moderation: { note: 'n' } })).toBe('n');
    expect(moderationNoteOf({ moderation: [{ note: 'n' }] })).toBe('n');
  });

  it('is null when the embed is null, empty, missing or has no note — what anyone but the author or a moderator gets', () => {
    expect(moderationNoteOf({ moderation: null })).toBeNull();
    expect(moderationNoteOf({ moderation: [] })).toBeNull();
    expect(moderationNoteOf({})).toBeNull();
    expect(moderationNoteOf({ moderation: { note: null } })).toBeNull();
  });
});

describe('pendingModerationNote', () => {
  it('shows the note on a pending or a rejected post', () => {
    expect(pendingModerationNote({ status: 'pending', moderation: { note: 'n' } })).toBe('n');
    expect(pendingModerationNote({ status: 'rejected', moderation: [{ note: 'n' }] })).toBe('n');
  });

  it('never on an approved post, nor on a row without a status', () => {
    expect(pendingModerationNote({ status: 'approved', moderation: { note: 'n' } })).toBeNull();
    expect(pendingModerationNote({ moderation: { note: 'n' } })).toBeNull();
  });
});

describe('the screens read the note from the moderation record only', () => {
  const HOME = readSource('src/hooks/useHomeFeed.ts');
  const BUSINESS = readSource('src/components/BusinessPage.tsx');
  const PROFILE = readSource('src/pages/ProfilePage.tsx');
  const QUEUE = readSource('src/components/AdminPostApprovals.tsx');

  it('embeds the record through the one select', () => {
    expect(POST_MODERATION_SELECT).toBe('moderation:post_moderation!post_moderation_post_id_fkey(note)');
    expect(HOME).toContain('status, ${POST_MODERATION_SELECT},');
    expect(QUEUE).toContain('${POST_MODERATION_SELECT}, author_id, business_id,');
    // The own-profile grid shows the author's pending and rejected posts with their note.
    expect(PROFILE).toContain('${POST_MODERATION_SELECT}, ${POST_SLIDES_SELECT}');
  });

  it('a post card gets a note only through pendingModerationNote; the approvals queue through moderationNoteOf', () => {
    expect(HOME).toContain('moderation_note: pendingModerationNote(post),');
    expect(PROFILE).toContain('moderation_note: pendingModerationNote(post),');
    expect(QUEUE).toContain('moderation_note: moderationNoteOf(post),');
  });

  it('no screen reads the note off the post row any more', () => {
    for (const source of [HOME, BUSINESS, PROFILE]) {
      expect(source).not.toContain('post.moderation_note');
    }
  });

  it('no string in a screen names the column — a select list, wherever the name sits in it, included', () => {
    // Every template and quoted literal: the select lists are among them.
    const literalsOf = (source: string): string[] => source.match(/`[^`]*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g) ?? [];
    for (const source of [HOME, BUSINESS, PROFILE, QUEUE]) {
      expect(literalsOf(source).filter((text) => /\bmoderation_note\b/.test(text))).toEqual([]);
    }
    // Not vacuous: the select lists that embed the record are among the literals read.
    for (const source of [HOME, BUSINESS, PROFILE, QUEUE]) {
      expect(literalsOf(source).some((text) => text.includes('${POST_MODERATION_SELECT}'))).toBe(true);
    }
    expect(literalsOf('.select(`id,\n  moderation_note\n`)').some((text) => /\bmoderation_note\b/.test(text))).toBe(true);
  });
});
