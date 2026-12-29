import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The community group page, asserted on its source: everything it shows is the group's own,
 * and every action it offers is one the database actually performs (the owner, 2026-10-09:
 * "as funcionalidades devem ser bem organizadas e reais").
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const MIGRATION = readSource('supabase/migrations/20261009260000_group_moderation_deletes.sql');

function body(name: string): string {
  const start = PAGE.indexOf(`const ${name} = async`);
  expect(start, `${name} exists`).toBeGreaterThan(-1);
  return PAGE.slice(start, PAGE.indexOf('\n  };\n', start));
}

describe('the group page shows only real figures', () => {
  it('has no invented member, online or date figures', () => {
    for (const invented of ['5.2k', '>142<', '15 Jan 2024', '01/01/2024', "'2024-01-01T00:00:00.000Z'"]) {
      expect(PAGE).not.toContain(invented);
    }
  });

  it('reads the member count the database keeps, and the day the group began', () => {
    expect(PAGE).toContain('data.members_count');
    expect(PAGE).toContain('setGroupCreatedAt(data.created_at');
    // The seeded `member_count` column holds made-up figures (8000, 12000…): never shown here.
    expect(PAGE).not.toMatch(/\bmember_count\b/);
  });

  it('describes the group with its own description first', () => {
    expect(PAGE).toContain("{groupDescription || t('communityPurposeDesc')}");
  });

  it('fills the avatar with the group\'s own, real flag — never a borrowed one', () => {
    // The flag column only: country_code names where a themed group was seeded (CPLP → br),
    // and the destination the name ends in is another country's flag (Portugal ≠ Angola).
    expect(PAGE).toContain("setGroupFlag(data.flag || '');");
    expect(PAGE).toContain('const code = flagEmojiToCountryCode(groupFlag);');
    expect(PAGE).not.toMatch(/groupCountryCode|destination\?\.flag|matchDestinationCountry/);
    // The real flag picture, the same one the lists, search and suggestions show — sharp on a
    // phone's denser screen, and still one image (srcset picks one candidate).
    expect(PAGE).toContain('src={`https://flagcdn.com/w160/${code}.png`}');
    expect(PAGE).toContain('srcSet={`https://flagcdn.com/w320/${code}.png 2x`}');
    // A flag that cannot be fetched gives way to the group's emoji for that flag only.
    expect(PAGE).toContain('onError={() => setFailedFlagCode(code)}');
    expect(PAGE).toContain('code !== failedFlagCode');
  });
});

describe('every action is one the database performs', () => {
  it('stores a message reaction in the database, and has no mute switch that lived only in this browser', () => {
    expect(PAGE).toContain('handleReaction');
    expect(PAGE).toContain('groupMessageApi.react');
    expect(PAGE).toContain('message_reactions(emoji, user_id)');
    expect(PAGE).not.toContain("from('message_reactions')");
    expect(PAGE).not.toContain('setIsMuted');
    expect(PAGE).not.toContain('Silenciar Notificações');
    expect(PAGE).toContain("rpc('set_group_notifications'");
  });

  it('deletes check what the database actually deleted, and say a refusal', () => {
    for (const name of ['handleDeleteTopic', 'handleRemoveMember', 'handleDeleteMessage']) {
      const fn = body(name);
      expect(fn, name).toContain(".delete()");
      expect(fn, name).toContain(".select('id')");
      expect(fn, name).toContain('if (!data?.length)');
      expect(fn, name).toContain("t('groupActionNotAllowed')");
    }
  });

  it('deletes a topic in one statement — its messages cascade', () => {
    expect(body('handleDeleteTopic')).not.toContain(".from('messages')");
  });

  it('asks in the platform\'s dialog, never the browser\'s confirm()', () => {
    expect(PAGE).not.toMatch(/(^|[^.\w])confirm\(/m);
    expect(PAGE).toContain('<ConfirmDialog');
  });

  it('shares the group for real', () => {
    // The link handed out is always the site's (siteUrl, src/lib/platform.ts), never the app's own origin.
    expect(PAGE).toContain('setShareTarget({ url: siteUrl(`/chat-group/${id}`)');
  });

  it('keeps a topic\'s conversation for members, as the database does', () => {
    expect(PAGE).toContain('data-testid="group-members-only"');
    expect(PAGE).toContain('{isMember !== false && (');
  });
});

describe('the moderation the page offers exists in the database', () => {
  it('adds exactly the three delete policies, on the platform\'s admin predicate', () => {
    expect(MIGRATION).toMatch(/create policy group_topics_delete_author_or_admin on public\.group_topics\s+for delete to authenticated\s+using \(created_by = \(select auth\.uid\(\)\) or \(select public\.is_admin\(\)\)\);/);
    expect(MIGRATION).toMatch(/create policy group_members_delete_by_admin on public\.group_members\s+for delete to authenticated\s+using \(\(select public\.is_admin\(\)\)\);/);
    expect(MIGRATION).toMatch(/create policy messages_delete_group_message_by_admin on public\.messages\s+for delete to authenticated\s+using \(group_id is not null and \(select public\.is_admin\(\)\)\);/);
    expect(MIGRATION.match(/create policy/g)).toHaveLength(3);
  });
});
