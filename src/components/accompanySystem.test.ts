import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * "Acompanhar" — the person-to-person accompany system. Asserted against source, the same
 * approach as storySignals.test.ts/feedPageClient.test.ts: no component-rendering harness
 * exists in this repo, so the properties that matter (never a direct table write, optimistic
 * rollback on failure, the self-guard, RPC-only writes) are checked in the code itself.
 */

const ACCOMPANY_CLIENT = fs.readFileSync(
  path.join(process.cwd(), 'src/lib/recommendations/accompany.ts'),
  'utf8'
);
const HOOK_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/hooks/useAccompanyRelationship.ts'),
  'utf8'
);
const BUTTON_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/AccompanyButton.tsx'),
  'utf8'
);
const SHEET_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/CompanionsListSheet.tsx'),
  'utf8'
);
const PROFILE_PAGE = fs.readFileSync(
  path.join(process.cwd(), 'src/pages/ProfilePage.tsx'),
  'utf8'
);

describe('the client never writes user_follows directly', () => {
  it('follow/unfollow go through the validated RPCs, never a table insert/delete', () => {
    expect(ACCOMPANY_CLIENT).toContain("supabase.rpc('follow_user'");
    expect(ACCOMPANY_CLIENT).toContain("supabase.rpc('unfollow_user'");
    expect(ACCOMPANY_CLIENT).not.toMatch(/from\(['"]user_follows['"]\)\s*\.\s*(insert|delete|update)/);
  });

  it('writes throw on failure, matching blocking.ts — an optimistic caller must know to roll back', () => {
    const followIdx = ACCOMPANY_CLIENT.indexOf('export async function followUser');
    const followEnd = ACCOMPANY_CLIENT.indexOf('\n}', followIdx);
    expect(ACCOMPANY_CLIENT.slice(followIdx, followEnd)).toContain('if (error) throw error;');

    const unfollowIdx = ACCOMPANY_CLIENT.indexOf('export async function unfollowUser');
    const unfollowEnd = ACCOMPANY_CLIENT.indexOf('\n}', unfollowIdx);
    expect(ACCOMPANY_CLIENT.slice(unfollowIdx, unfollowEnd)).toContain('if (error) throw error;');
  });

  it('reads degrade to an empty/false shape instead of throwing', () => {
    expect(ACCOMPANY_CLIENT).toContain('catch {\n    return EMPTY_STATUS;');
  });
});

describe('useAccompanyRelationship optimistic update', () => {
  it('applies the optimistic state on mutate, and reverts it on error', () => {
    const followIdx = HOOK_SOURCE.indexOf('const followMutation = useMutation({');
    const followBlock = HOOK_SOURCE.slice(followIdx, followIdx + 500);
    expect(followBlock).toContain('applyOptimistic(true)');
    expect(followBlock).toContain('onError: () => applyOptimistic(false)');

    const unfollowIdx = HOOK_SOURCE.indexOf('const unfollowMutation = useMutation({');
    const unfollowBlock = HOOK_SOURCE.slice(unfollowIdx, unfollowIdx + 500);
    expect(unfollowBlock).toContain('applyOptimistic(false)');
    expect(unfollowBlock).toContain('onError: () => applyOptimistic(true)');
  });

  it('never mutates or reads while the two accounts are the same (isSelf guard)', () => {
    expect(HOOK_SOURCE).toContain("isSelf = Boolean(viewerId && userId && viewerId === userId)");
    expect(HOOK_SOURCE).toContain('enabled = Boolean(viewerId) && Boolean(userId) && !isSelf');
  });

  it('records the recommendation event only after the RPC resolves, not optimistically', () => {
    const followIdx = HOOK_SOURCE.indexOf('const followMutation = useMutation({');
    const followBlock = HOOK_SOURCE.slice(followIdx, followIdx + 500);
    // recordRecEvent lives in onSuccess, not onMutate — it must not fire before the server
    // has actually accepted the relationship change.
    expect(followBlock.indexOf('onSuccess:')).toBeLessThan(followBlock.indexOf("recordRecEvent") + 1);
    expect(followBlock).toMatch(/onSuccess: \(\) => \{\s*recordRecEvent/);
  });

  it('invalidates the broad recommendations root on settle, since ranking now depends on the accompany graph', () => {
    expect(HOOK_SOURCE).toContain('queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all })');
  });
});

describe('AccompanyButton', () => {
  it('renders nothing for your own profile', () => {
    expect(BUTTON_SOURCE).toContain("if (!session?.user?.id || !userId || userId === session.user.id) return null;");
  });

  it('exposes a dynamic, state-specific accessible label rather than relying on icon alone', () => {
    expect(BUTTON_SOURCE).toContain('aria-label={rel.isAccompanying ? stopLabel : accompanyLabel}');
  });

  it('the already-accompanying state opens a menu rather than immediately unfollowing on tap', () => {
    const idx = BUTTON_SOURCE.indexOf('const handlePrimary');
    const block = BUTTON_SOURCE.slice(idx, idx + 300);
    expect(block).toContain('setMenuOpen((open) => !open)');
    expect(block).not.toContain('unaccompany()');
  });
});

describe('CompanionsListSheet privacy', () => {
  it('reads through list_companions/list_accompanying, which already apply the viewer\'s block exclusion server-side', () => {
    expect(SHEET_SOURCE).toContain('fetchCompanions(userId)');
    expect(SHEET_SOURCE).toContain('fetchAccompanying(userId)');
  });

  it('the query key is viewer-scoped, so one viewer\'s filtered list is never served to another', () => {
    expect(SHEET_SOURCE).toContain('queryKeys.accompany.companions(viewerId, userId)');
    expect(SHEET_SOURCE).toContain('queryKeys.accompany.accompanying(viewerId, userId)');
  });
});

describe('ProfilePage wiring', () => {
  it('renders the accompany button, the counters, and both list sheets', () => {
    expect(PROFILE_PAGE).toContain('<AccompanyButton userId={profile.id}');
    expect(PROFILE_PAGE).toContain("setCompanionsSheet('companions')");
    expect(PROFILE_PAGE).toContain("setCompanionsSheet('accompanying')");
    expect(PROFILE_PAGE).toContain('<CompanionsListSheet');
  });
});
