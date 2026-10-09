import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, UserCheck, Users, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { socialApi, describeSocialError } from '../lib/socialApi';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { recordRecEvent } from '../lib/recommendations/signals';

/**
 * Follow / unfollow a business page, with the live follower count beside it.
 *
 * The row in business_followers IS the follow — RLS only lets a user create a row for
 * themselves and delete their own, and there is no UPDATE grant at all, so the button
 * cannot be used to act on anyone else's behalf. The count on business_profiles is
 * maintained by a database trigger, not by this component. The write itself goes
 * through the Worker's rate-limited `/api/social/follow` (production hardening) rather
 * than straight to Supabase — see `worker/index.ts` `handleSocialToggle`.
 */
export function FollowBusinessButton({
  businessId,
  isOwner = false,
  className,
  showCount = true,
  onCountChange,
  iconOnly = false,
  appearance = 'pill',
}: {
  businessId: string;
  isOwner?: boolean;
  className?: string;
  showCount?: boolean;
  onCountChange?: (count: number | null) => void;
  /**
   * Collapses to a symbol-only button BELOW the `sm` breakpoint (the "Seguir"/"A seguir"
   * label returns at `sm:` and up) — for a dense list row (SearchPage's specialist rows),
   * where the full-width button crowds a mobile-width card. Off by default so every
   * existing call site (BusinessPage, suggestion rails) is completely unaffected.
   */
  iconOnly?: boolean;
  /**
   * `contact`: one of the profile header's round glass buttons (ContactProfileAction's circle,
   * the owner's iOS 26 reference) — the symbol alone, the words as its accessible name and
   * tooltip. Same follow, same count; only the drawing changes.
   */
  appearance?: 'pill' | 'contact';
}) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [count, setCount] = useState<number | null>(null);
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!businessId) return;
    const [{ count: total }, mine] = await Promise.all([
      supabase
        .from('business_followers')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId),
      user
        ? supabase
            .from('business_followers')
            .select('id')
            .eq('business_id', businessId)
            .eq('user_id', user.id)
            .maybeSingle()
        : Promise.resolve({ data: null } as any),
    ]);
    setCount(total ?? 0);
    setFollowing(Boolean(mine?.data));
  }, [businessId, user]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { onCountChange?.(count); }, [count, onCountChange]);

  const toggle = async () => {
    if (!user) {
      addToast(t('signInToAccessFeatures'), 'error');
      return;
    }
    const next = !following;
    // Optimistic: the button reacts immediately, and rolls back if the write fails.
    setFollowing(next);
    setCount((c) => (c === null ? c : Math.max(0, c + (next ? 1 : -1))));
    setBusy(true);
    try {
      // The Worker tolerates the desired state already holding (an existing row, or
      // nothing to delete) as success, so a retried request converges safely.
      await socialApi.follow(businessId, next);
      // Cross-surface learning (accompany system §17): a specialist follow/unfollow is
      // strong topic/country/industry evidence, fed through the same generic ingestion
      // path every other behavioural event uses — no bespoke scoring code needed here,
      // rec_record_events already knows how to credit affinity from a 'specialist' kind.
      recordRecEvent(
        { type: next ? 'follow' : 'unfollow', kind: 'specialist', id: businessId },
        'business_page'
      );
    } catch (err) {
      setFollowing(!next);
      setCount((c) => (c === null ? c : Math.max(0, c + (next ? -1 : 1))));
      addToast(describeSocialError(err, t('forcedSubmitError'), t('accountLockedApi')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const followers = (
    <span className="flex items-center gap-1.5 text-sm md:text-xs font-semibold text-muted-foreground">
      <Users size={14} className="shrink-0" />
      {count ?? '—'} {t('followers')}
    </span>
  );

  // The owner sees the audience number, not a button to follow themselves.
  if (isOwner) {
    return showCount ? <div className={cn("flex items-center", className)}>{followers}</div> : null;
  }

  if (appearance === 'contact') {
    const label = following ? t('followingButton') : t('follow');
    return (
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-label={label}
        title={label}
        className="contact-profile-action ui-liquid"
      >
        <span className="contact-profile-action-icon" aria-hidden="true">
          {busy ? <Loader2 className="animate-spin" /> : following ? <UserCheck /> : <UserPlus />}
        </span>
        <span className="contact-profile-action-label">{label}</span>
      </button>
    );
  }

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <button
        onClick={toggle}
        disabled={busy}
        aria-label={following ? t('followingButton') : t('follow')}
        className={cn(
          "rounded-sm font-semibold tracking-[0.1em] border transition-all active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60",
          iconOnly
            ? "p-2 sm:px-5 sm:py-2 md:px-6 md:py-2.5 text-sm sm:text-sm md:text-xs"
            : "px-5 md:px-6 py-2 md:py-2.5 text-sm md:text-xs",
          following
            ? "bg-surface-2 text-foreground border-border hover:bg-border"
            : "bg-cta text-cta-foreground border-cta hover:opacity-90"
        )}
      >
        {busy
          ? <Loader2 size={14} className="animate-spin shrink-0" />
          : following ? <UserCheck size={14} className="shrink-0" /> : <UserPlus size={14} className="shrink-0" />}
        <span className={cn(iconOnly && 'hidden sm:inline')}>
          {following ? t('followingButton') : t('follow')}
        </span>
      </button>
      {showCount && followers}
    </div>
  );
}

export default FollowBusinessButton;
