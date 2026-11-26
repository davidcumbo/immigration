import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: mocks.rpc } }));

import { invalidateAfterBlockChange } from '../lib/recommendations/blocking';
import { fetchAccompanyStatus, fetchAccompanyStatusBatch } from '../lib/recommendations/accompany';
import { queryKeys } from '../lib/queryKeys';

/**
 * "Acompanhar" — the person-to-person accompany system. Asserted against source, the same
 * approach as storySignals.test.ts/feedPageClient.test.ts: no component-rendering harness
 * exists in this repo, so the properties that matter (never a direct table write, optimistic
 * rollback on failure, the self-guard, RPC-only writes) are checked in the code itself.
 */

const ACCOMPANY_CLIENT = readSource('src/lib/recommendations/accompany.ts');
const HOOK_SOURCE = readSource('src/hooks/useAccompanyRelationship.ts');
const BUTTON_SOURCE = readSource('src/components/AccompanyButton.tsx');
const SHEET_SOURCE = readSource('src/components/CompanionsListSheet.tsx');
const PROFILE_PAGE = readSource('src/pages/ProfilePage.tsx');
const ACTION_MENU = readSource('src/components/UserActionMenu.tsx');
const BLOCKED_ACCOUNTS = readSource('src/components/settings/BlockedAccounts.tsx');

describe('a block, mute or unblock refreshes what it changes', () => {
  // Statuses are held for ten minutes; a block must not wait that long to show.
  it('marks every ranking, the Shorts grid, every accompany list and the status with that account stale — no other status', () => {
    const client = new QueryClient();
    const changed = [
      queryKeys.accompany.status('viewer', 'blocked-one'),
      queryKeys.accompany.statusBatch('viewer', ['blocked-one', 'someone']),
      queryKeys.accompany.companions('viewer', 'profile'),
      queryKeys.accompany.accompanying('viewer', 'profile'),
      queryKeys.accompany.counts('blocked-one'),
      queryKeys.recommendations.surface('viewer', 'people', 50),
      queryKeys.feed.shortsGrid('viewer'),
    ];
    // A block tears down only the edge between the two accounts (block_user): every other status still holds.
    const unchanged = [queryKeys.accompany.status('viewer', 'someone'), queryKeys.accompany.status('viewer', 'another')];
    for (const key of [...changed, ...unchanged]) client.setQueryData(key, { following: true });

    invalidateAfterBlockChange(client, 'viewer', 'blocked-one');

    for (const key of changed) expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
    for (const key of unchanged) expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(false);
  });

  it('runs after every block, mute and unblock — the action menu and the blocked-accounts list', () => {
    const afterChange = ACTION_MENU.slice(ACTION_MENU.indexOf('const afterChange'), ACTION_MENU.indexOf('const runAction'));
    expect(afterChange).toContain('invalidateAfterBlockChange(queryClient, user?.id, userId);');
    for (const action of ['handleMute', 'handleUnmute', 'handleUnblock', 'confirmBlock']) {
      const start = ACTION_MENU.indexOf(`const ${action} =`);
      expect(ACTION_MENU.slice(start, ACTION_MENU.indexOf('}, \'rec', start))).toContain('afterChange(');
    }
    expect(BLOCKED_ACCOUNTS).toMatch(/await unblockUser\(userId\);\s*invalidateAfterBlockChange\(queryClient, user\?\.id, userId\);/);
  });
});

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
});

describe('the reads', () => {
  it('the status read throws on a failure, so "not accompanying" is never cached as the server\'s answer', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'unavailable' } });
    await expect(fetchAccompanyStatus('someone')).rejects.toMatchObject({ message: 'unavailable' });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(fetchAccompanyStatus('someone')).rejects.toThrow('rec_accompany_status');
    mocks.rpc.mockResolvedValueOnce({ data: { following: 'yes' }, error: null });
    await expect(fetchAccompanyStatus('someone')).rejects.toThrow('rec_accompany_status');
    mocks.rpc.mockResolvedValueOnce({ data: { following: true }, error: null });
    await expect(fetchAccompanyStatus('someone')).resolves.toEqual({ following: true });

    // Through the cache the button reads (held ten minutes): a failure leaves no answer behind.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = queryKeys.accompany.status('viewer', 'someone');
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'unavailable' } });
    await client.fetchQuery({ queryKey: key, queryFn: () => fetchAccompanyStatus('someone') }).catch(() => undefined);
    expect(client.getQueryData(key)).toBeUndefined();
    expect(client.getQueryState(key)?.status).toBe('error');
  });

  it('the batch read still degrades to nothing, so each row then asks for itself', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'unavailable' } });
    await expect(fetchAccompanyStatusBatch(['a', 'b'])).resolves.toEqual({});
  });
});

describe('useAccompanyRelationship optimistic update', () => {
  it('applies the optimistic state on mutate, and reverts it on error', () => {
    const followIdx = HOOK_SOURCE.indexOf('const followMutation = useMutation({');
    const unfollowIdx = HOOK_SOURCE.indexOf('const unfollowMutation = useMutation({');
    const followBlock = HOOK_SOURCE.slice(followIdx, unfollowIdx);
    expect(followBlock).toContain('applyOptimistic(true)');
    expect(followBlock).toContain('onError: () => applyOptimistic(false)');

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
    const followBlock = HOOK_SOURCE.slice(followIdx, HOOK_SOURCE.indexOf('const unfollowMutation = useMutation({'));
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

  // The owner, 2026-10-24: a second tap stops accompanying ("clicando novamente no botão") — a
  // toggle, its state announced as pressed; AccompanyButton.test.tsx taps it both ways.
  it('a tap on the accompanying state stops accompanying, with no menu in between', () => {
    const idx = BUTTON_SOURCE.indexOf('const toggle = async () => {');
    const block = BUTTON_SOURCE.slice(idx, BUTTON_SOURCE.indexOf('};', idx));
    expect(block).toContain('await (rel.isAccompanying ? rel.unaccompany() : rel.accompany());');
    expect(BUTTON_SOURCE).toContain('aria-pressed={rel.isAccompanying}');
    expect(BUTTON_SOURCE).not.toContain('role="menu"');
  });
});

describe('CompanionsListSheet privacy', () => {
  it('reads through list_companions/list_accompanying, which already apply the viewer\'s block exclusion server-side', () => {
    expect(SHEET_SOURCE).toContain('fetchCompanions(userId, COMPANIONS_PAGE_SIZE, offset)');
    expect(SHEET_SOURCE).toContain('fetchAccompanying(userId, COMPANIONS_PAGE_SIZE, offset)');
    expect(SHEET_SOURCE).toContain('useInfiniteQuery');
    expect(SHEET_SOURCE).toContain('totalCount');
  });

  it('the query key is viewer-scoped, so one viewer\'s filtered list is never served to another', () => {
    expect(SHEET_SOURCE).toContain('queryKeys.accompany.companions(viewerId, userId)');
    expect(SHEET_SOURCE).toContain('queryKeys.accompany.accompanying(viewerId, userId)');
  });
});

describe('ProfilePage wiring', () => {
  // On a profile the avatar is the Acompanhar button (the owner, 2026-10-24), wired to the same
  // relationship the counters read.
  it('makes the avatar the accompany button, and draws the counters and both list sheets', () => {
    expect(PROFILE_PAGE).toContain("const accompanyRel = useAccompanyRelationship(effectiveId, 'profile', {");
    expect(PROFILE_PAGE).toContain('includeCounts: !!sessionUser,');
    expect(PROFILE_PAGE).toContain('displayName: profile?.full_name ?? profile?.username ?? null,');
    expect(HOOK_SOURCE).toContain('openSimilarAfterAccompany');
    expect(HOOK_SOURCE).toContain("t('accompanyStartedNamed')");
    expect(HOOK_SOURCE).toContain("addToast(message, 'success')");
    expect(PROFILE_PAGE).toContain('on: accompanyRel.isAccompanying,');
    expect(PROFILE_PAGE).toContain('accompany={avatarAccompany}');
    expect(PROFILE_PAGE).toContain("setCompanionsSheet('companions')");
    expect(PROFILE_PAGE).toContain("setCompanionsSheet('accompanying')");
    expect(PROFILE_PAGE).toContain('<CompanionsListSheet');
    expect(PROFILE_PAGE).toContain('totalCount={');
    expect(PROFILE_PAGE).toContain('accompanyRel.companionCount');
    expect(PROFILE_PAGE).toContain('accompanyRel.accompanyingCount');
  });
});
