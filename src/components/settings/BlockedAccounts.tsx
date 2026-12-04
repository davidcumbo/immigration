import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { fetchBlockedUsers, invalidateAfterBlockChange, unblockUser, type BlockedUser } from '../../lib/recommendations/blocking';

/**
 * Settings > Account > blocked/muted profiles.
 *
 * Moved out of Settings > Preferences (ContentPreferences used to render this inline,
 * alongside "use my activity to personalize") on request: blocking is a privacy and safety
 * control, not a content-personalization one, so it belongs beside 2FA and the account
 * danger zone instead.
 *
 * A blocked list that cannot be reviewed is a trap: people block in a moment of friction
 * and need a way back. Failing to load it must not take the rest of the Account tab down —
 * same discipline the old inline version had.
 */

// This renders as Settings > Account's ONLY card for this section — Settings wraps it
// with just a section label, no card of its own, so this must never be nested inside one.
const CARD = 'ui-card ui-card--padded';

export function BlockedAccounts() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchBlockedUsers()
      .catch(() => [] as BlockedUser[])
      .then((loaded) => {
        if (cancelled) return;
        setBlocked(loaded);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const undoBlock = async (userId: string) => {
    const previous = blocked;
    // Optimistic, with a rollback: a list that silently keeps someone after an apparent
    // unblock is worse than an error.
    setBlocked(blocked.filter((b) => b.id !== userId));
    try {
      await unblockUser(userId);
      invalidateAfterBlockChange(queryClient, user?.id, userId);
      addToast(t('recSaved') || 'Saved', 'success');
    } catch {
      setBlocked(previous);
      addToast(t('recSaveFailed') || 'Could not save', 'error');
    }
  };

  if (loading) {
    return (
      <div className={cn(CARD, 'flex items-center gap-2 text-sm text-muted-foreground')}>
        <Loader2 size={16} className="animate-spin" />
      </div>
    );
  }

  if (blocked.length === 0) {
    return (
      <div className={CARD}>
        <p className="text-xs text-muted-foreground">
          {t('recBlockedEmpty') || 'Ainda não bloqueou nem silenciou ninguém.'}
        </p>
      </div>
    );
  }

  return (
    <div className={cn(CARD, 'space-y-2')}>
      {blocked.map((entry) => (
        <div
          key={entry.id}
          className="flex items-center justify-between gap-3 rounded-sm border border-border bg-surface px-3 py-2"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2">
              <Avatar src={entry.avatarUrl ?? ''} userId={entry.id} className="h-full w-full object-cover" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-foreground">
                {entry.fullName || t('user')}
              </span>
              <span className="block text-xs text-muted-foreground">
                {entry.kind === 'mute' ? t('recMuted') : t('recBlocked')}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => void undoBlock(entry.id)}
            className="shrink-0 rounded-sm border border-border bg-surface-2 px-3 py-1.5 text-xs font-bold text-foreground transition-colors hover:bg-border"
          >
            {t('recUnblock')}
          </button>
        </div>
      ))}
    </div>
  );
}
