import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, Activity, Loader2, Globe2, ShieldOff, Target as TargetIcon } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { fetchBlockedUsers, unblockUser, type BlockedUser } from '../../lib/recommendations/blocking';
import {
  fetchRecPreferences,
  fetchRecProfile,
  saveRecPreferences,
} from '../../lib/recommendations/client';
import {
  DEFAULT_REC_PREFERENCES,
  type RecIntentType,
  type RecPreferences,
  type RecProfile,
} from '../../lib/recommendations/types';

/**
 * Settings > Preferences > Content preferences (§26).
 *
 * Two switches and a read-back of what the engine believes.
 *
 * The read-back is the part that matters and the part most systems skip: a personalization
 * control the user cannot verify is not really a control. Showing the inferred topics and
 * countries back to them — as plain labels, never scores — is what makes "use my activity"
 * a decision rather than a leap of faith, and it is also the honest answer to "why am I
 * seeing this" at the account level rather than per item.
 *
 * Turning activity learning OFF erases the behavioural profile server-side. That is
 * deliberate and is what the switch says: keeping old inferences while refusing new ones
 * would be a lie of omission.
 */

/** Objectives, in the same closed vocabulary the database enforces. */
const GOAL_OPTIONS: RecIntentType[] = [
  'move_to_country',
  'work_in_country',
  'study_in_country',
  'find_accommodation',
  'understand_visa',
  'prepare_documents',
  'settle_in_country',
  'start_business',
];

/** Matches the toggle used by the relationship-mode switch directly above this panel. */
function Toggle({
  checked,
  disabled,
  onToggle,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      disabled={disabled}
      className={cn(
        'w-12 h-6 rounded-full relative shrink-0 transition-colors disabled:opacity-50',
        checked ? 'bg-accent' : 'bg-border'
      )}
    >
      <span
        className={cn(
          'absolute top-1 w-4 h-4 bg-white rounded-full transition-all',
          checked ? 'left-7' : 'left-1'
        )}
      />
    </button>
  );
}

export function ContentPreferences() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [prefs, setPrefs] = useState<RecPreferences>(DEFAULT_REC_PREFERENCES);
  const [profile, setProfile] = useState<RecProfile | null>(null);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedPrefs, loadedProfile, loadedBlocks] = await Promise.all([
        fetchRecPreferences(),
        fetchRecProfile(),
        // A blocked list that cannot be reviewed is a trap: people block in a moment of
        // friction and need a way back. Failing to load it must not take the rest of the
        // panel down with it.
        fetchBlockedUsers().catch(() => [] as BlockedUser[]),
      ]);
      if (cancelled) return;
      setPrefs(loadedPrefs);
      setProfile(loadedProfile);
      setBlocked(loadedBlocks);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Optimistic, with a rollback.
   *
   * A switch that visibly lags behind the tap reads as broken, but a switch that stays
   * flipped after a failed save is worse — the user believes a choice was recorded that
   * was not. So: flip immediately, revert on error, and say so.
   */
  const patch = async (change: Partial<RecPreferences>) => {
    const previous = prefs;
    setPrefs({ ...prefs, ...change });
    setSaving(true);
    try {
      const saved = await saveRecPreferences(change);
      setPrefs(saved);
      // Disabling activity learning wipes the profile server-side; reflect that at once
      // rather than leaving stale inferences on screen.
      if (change.useActivity === false) setProfile(null);
      else setProfile(await fetchRecProfile());
      addToast(t('recSaved') || 'Saved', 'success');
    } catch {
      setPrefs(previous);
      addToast(t('recSaveFailed') || 'Could not save', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleGoal = (goal: RecIntentType) => {
    const next = prefs.goals.includes(goal)
      ? prefs.goals.filter((g) => g !== goal)
      : [...prefs.goals, goal].slice(0, 10);
    void patch({ goals: next });
  };

  const inferredTopics = useMemo(() => profile?.topics?.slice(0, 8) ?? [], [profile]);
  const inferredCountries = useMemo(() => profile?.countries?.slice(0, 5) ?? [], [profile]);

  const undoBlock = async (userId: string) => {
    const previous = blocked;
    // Optimistic, with the same rollback discipline as the switches above: a list that
    // silently keeps someone after an apparent unblock is worse than an error.
    setBlocked(blocked.filter((b) => b.id !== userId));
    try {
      await unblockUser(userId);
      addToast(t('recSaved') || 'Saved', 'success');
    } catch {
      setBlocked(previous);
      addToast(t('recSaveFailed') || 'Could not save', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 size={16} className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="pt-8 border-t border-border">
      <h4 className="font-medium text-sm text-foreground mb-4 flex items-center gap-2">
        <Sparkles size={18} className="text-muted-foreground" />
        {t('recSectionTitle')}
      </h4>

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4 p-4 bg-surface-2 rounded-md border border-border">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{t('recPersonalizedLabel')}</p>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {t('recPersonalizedDesc')}
            </p>
          </div>
          <Toggle
            checked={prefs.personalizedRecommendations}
            disabled={saving}
            label={t('recPersonalizedLabel')}
            onToggle={() =>
              void patch({ personalizedRecommendations: !prefs.personalizedRecommendations })
            }
          />
        </div>

        <div className="flex items-center justify-between gap-4 p-4 bg-surface-2 rounded-md border border-border">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground flex items-center gap-2">
              <Activity size={14} className="text-muted-foreground shrink-0" />
              {t('recUseActivityLabel')}
            </p>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              {t('recUseActivityDesc')}
            </p>
          </div>
          <Toggle
            checked={prefs.useActivity}
            disabled={saving}
            label={t('recUseActivityLabel')}
            onToggle={() => void patch({ useActivity: !prefs.useActivity })}
          />
        </div>

        {/* Explicit objectives. These work even with activity learning off, which is what
            keeps personalization useful for someone who has opted out of tracking. */}
        <div className="p-4 bg-surface-2 rounded-md border border-border">
          <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-3">
            <TargetIcon size={14} className="text-muted-foreground shrink-0" />
            {t('recGoalsLabel')}
          </p>
          <div className="flex flex-wrap gap-2">
            {GOAL_OPTIONS.map((goal) => {
              const active = prefs.goals.includes(goal);
              return (
                <button
                  key={goal}
                  type="button"
                  disabled={saving}
                  onClick={() => toggleGoal(goal)}
                  className={cn(
                    'px-3 py-1.5 rounded-sm text-xs font-semibold border transition-colors disabled:opacity-50',
                    active
                      ? 'bg-cta border-transparent text-cta-foreground font-bold'
                      : 'bg-surface border-border text-foreground hover:border-muted-foreground'
                  )}
                >
                  {t(goal) || goal.replace(/_/g, ' ')}
                </button>
              );
            })}
          </div>
        </div>

        {/* What the engine currently believes. Labels only — no scores, no counts, and
            nothing about how any of it was inferred. */}
        {(inferredTopics.length > 0 || inferredCountries.length > 0) && (
          <div className="p-4 bg-surface-2 rounded-md border border-border">
            <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-3">
              <Globe2 size={14} className="text-muted-foreground shrink-0" />
              {t('recWhyThis')}
            </p>
            {inferredCountries.length > 0 && (
              <div className="mb-3">
                <p className="text-xs text-muted-foreground mb-2">{t('recDestinationsLabel')}</p>
                <div className="flex flex-wrap gap-2">
                  {inferredCountries.map((country) => (
                    <span
                      key={country.id}
                      className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-surface border border-border text-foreground"
                    >
                      {country.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {inferredTopics.length > 0 && (
              <div>
                <p className="text-xs text-muted-foreground mb-2">{t('recTopicsLabel')}</p>
                <div className="flex flex-wrap gap-2">
                  {inferredTopics.map((topic) => (
                    <span
                      key={topic}
                      className="px-2.5 py-1 rounded-sm text-xs font-semibold bg-surface border border-border text-muted-foreground"
                    >
                      {t(topic) || topic.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Blocked and muted accounts. Shown only when there are any — an empty list is
            not information, and a permanently visible "Blocked accounts (0)" invites
            people to go looking for the feature rather than to use the app. */}
        {blocked.length > 0 && (
          <div className="p-4 bg-surface-2 rounded-md border border-border">
            <p className="text-sm font-medium text-foreground flex items-center gap-2 mb-3">
              <ShieldOff size={14} className="text-muted-foreground shrink-0" />
              {t('recBlockedLabel')}
            </p>
            <div className="space-y-2">
              {blocked.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded-sm border border-border bg-surface px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2">
                      <Avatar src={entry.avatarUrl ?? ''} className="h-full w-full object-cover" />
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
          </div>
        )}
      </div>
    </div>
  );
}
