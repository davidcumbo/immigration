import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { UiSectionLabel, UiCard, UiRow, UiChips } from '../ui/Surface';
import { Switch } from '../ui/Switch';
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

export function ContentPreferences() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [prefs, setPrefs] = useState<RecPreferences>(DEFAULT_REC_PREFERENCES);
  const [profile, setProfile] = useState<RecProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedPrefs, loadedProfile] = await Promise.all([
        fetchRecPreferences(),
        fetchRecProfile(),
      ]);
      if (cancelled) return;
      setPrefs(loadedPrefs);
      setProfile(loadedProfile);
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

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 size={16} className="animate-spin" />
      </div>
    );
  }

  return (
    <>
      <UiSectionLabel>{t('recSectionTitle')}</UiSectionLabel>
      <UiCard>
        <UiRow title={t('recPersonalizedLabel')} desc={t('recPersonalizedDesc')}>
          <Switch
            checked={prefs.personalizedRecommendations}
            disabled={saving}
            label={t('recPersonalizedLabel')}
            onChange={(next) => void patch({ personalizedRecommendations: next })}
          />
        </UiRow>
        <UiRow title={t('recUseActivityLabel')} desc={t('recUseActivityDesc')}>
          <Switch
            checked={prefs.useActivity}
            disabled={saving}
            label={t('recUseActivityLabel')}
            onChange={(next) => void patch({ useActivity: next })}
          />
        </UiRow>
      </UiCard>

      {/* Explicit objectives. These work even with activity learning off, which is what
          keeps personalization useful for someone who has opted out of tracking. */}
      <UiSectionLabel>{t('recGoalsLabel')}</UiSectionLabel>
      <UiCard padded>
        <UiChips
          options={GOAL_OPTIONS}
          selected={prefs.goals}
          onToggle={(goal) => toggleGoal(goal as RecIntentType)}
          renderLabel={(goal) => t(goal) || goal.replace(/_/g, ' ')}
        />
      </UiCard>

      {/* Starting over (Instagram's "reset suggested content"): the behavioural profile is erased
          server-side — the same erasure the activity switch does when turned off — and learning
          resumes at once if it was on. The explicit objectives above are kept: they were chosen. */}
      <UiSectionLabel>{t('recResetTitle')}</UiSectionLabel>
      <UiCard>
        <UiRow title={t('recResetLabel')} desc={t('recResetDesc')}>
          <button
            type="button"
            className="ui-chip"
            disabled={saving}
            onClick={async () => {
              if (!confirm(t('recResetConfirm'))) return;
              setSaving(true);
              try {
                await saveRecPreferences({ useActivity: false });
                if (prefs.useActivity) await saveRecPreferences({ useActivity: true });
                setProfile(null);
                addToast(t('recResetDone'), 'success');
              } catch {
                addToast(t('recSaveFailed') || 'Could not save', 'error');
              } finally {
                setSaving(false);
              }
            }}
          >
            {t('recResetAction')}
          </button>
        </UiRow>
      </UiCard>

      {/* What the engine currently believes. Labels only — no scores, no counts, and
          nothing about how any of it was inferred. */}
      {(inferredTopics.length > 0 || inferredCountries.length > 0) && (
        <>
          <UiSectionLabel>{t('recWhyThis')}</UiSectionLabel>
          <UiCard padded>
            {inferredCountries.length > 0 && (
              <div className="mb-3">
                <p className="ui-row-desc mb-2">{t('recDestinationsLabel')}</p>
                <div className="ui-chips">
                  {inferredCountries.map((country) => (
                    <span key={country.id} className="ui-chip">{country.name}</span>
                  ))}
                </div>
              </div>
            )}
            {inferredTopics.length > 0 && (
              <div>
                <p className="ui-row-desc mb-2">{t('recTopicsLabel')}</p>
                <div className="ui-chips">
                  {inferredTopics.map((topic) => (
                    <span key={topic} className="ui-chip">{t(topic) || topic.replace(/_/g, ' ')}</span>
                  ))}
                </div>
              </div>
            )}
          </UiCard>
        </>
      )}
    </>
  );
}
