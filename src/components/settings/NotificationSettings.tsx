import React, { useEffect, useState } from 'react';
import { Bell, ChevronRight, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { nativeBridge, type NativePushPermission } from '../../lib/nativeBridge';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_CATEGORIES,
  fetchNotificationPreferences,
  saveNotificationPreferences,
  type NotificationCategory,
  type NotificationPreferences,
} from '../../lib/notificationPreferencesClient';
import { cacheNotificationPreferences } from '../../lib/browserNotificationAlerts';
import { requestNotificationPermission } from '../../lib/permissionAsk';
import { UiCard, UiRow, UiSectionLabel } from '../ui/Surface';
import { Switch } from '../ui/Switch';
import './settings.css';

/**
 * Settings › Notificações. What leaves the platform for this member — push to the phone, e-mail —
 * and the categories muted on both channels (migration 20261106100000, through the Worker). The
 * list in /notifications always shows everything; these switches never hide a row there.
 *
 * On the phone the screen also says what the phone itself allows: a permission never asked for
 * gets a button; one refused is explained (the way back is the system settings).
 */

const CATEGORY_TEXT: Record<NotificationCategory, { label: string; desc: string }> = {
  bookings: { label: 'notifCategoryBookings', desc: 'notifCategoryBookingsDesc' },
  journey: { label: 'notifCategoryJourney', desc: 'notifCategoryJourneyDesc' },
  community: { label: 'notifCategoryCommunity', desc: 'notifCategoryCommunityDesc' },
  business: { label: 'notifCategoryBusiness', desc: 'notifCategoryBusinessDesc' },
  other: { label: 'notifCategoryOther', desc: 'notifCategoryOtherDesc' },
};

const PHONE_TEXT: Record<NativePushPermission, string> = {
  granted: 'notifThisPhoneGranted',
  denied: 'notifThisPhoneDenied',
  prompt: 'notifThisPhonePrompt',
  unknown: 'notifThisPhoneUnknown',
};

type Availability = 'loading' | 'ready' | 'unavailable' | 'failed';

export function NotificationSettings() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const bridge = nativeBridge();
  const [availability, setAvailability] = useState<Availability>('loading');
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [saving, setSaving] = useState(false);
  const [phone, setPhone] = useState<NativePushPermission | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchNotificationPreferences().then((outcome) => {
      if (cancelled) return;
      if (outcome.status === 'ok') {
        setPrefs(outcome.preferences);
        cacheNotificationPreferences(outcome.preferences);
      }
      setAvailability(outcome.status === 'ok' ? 'ready' : outcome.status);
    });
    if (bridge) void bridge.push.permission().then((state) => { if (!cancelled) setPhone(state); });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  /** Optimistic, with a rollback: a switch that stays flipped after a failed save is a lie. */
  const patch = async (change: Partial<NotificationPreferences>) => {
    const previous = prefs;
    const next = { ...prefs, ...change };
    setPrefs(next);
    // Gate browser OS alerts immediately — do not wait for the round-trip.
    cacheNotificationPreferences(next);
    // Turning push on in the browser: ask for Notification.permission so alerts can actually show.
    if (change.push === true && !bridge && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void requestNotificationPermission();
    }
    setSaving(true);
    const outcome = await saveNotificationPreferences(next);
    setSaving(false);
    if (outcome.status === 'ok') {
      setPrefs(outcome.preferences);
      cacheNotificationPreferences(outcome.preferences);
      addToast(t('recSaved'), 'success');
      return;
    }
    setPrefs(previous);
    cacheNotificationPreferences(previous);
    if (outcome.status === 'unavailable') setAvailability('unavailable');
    addToast(t('recSaveFailed'), 'error');
  };

  const toggleCategory = (category: NotificationCategory, wanted: boolean) => {
    const muted = wanted ? prefs.muted.filter((c) => c !== category) : [...new Set([...prefs.muted, category])];
    void patch({ muted });
  };

  const enableOnThisPhone = async () => {
    if (!bridge || !user || asking) return;
    setAsking(true);
    try {
      await bridge.push.register(user.id);
      setPhone(await bridge.push.permission());
    } finally {
      setAsking(false);
    }
  };

  const locked = availability !== 'ready' || saving;

  return (
    <>
      <UiCard>
        <UiRow title={t('notifPushLabel')} desc={t('notifPushDesc')}>
          {availability === 'loading'
            ? <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
            : <Switch checked={prefs.push} disabled={locked} label={t('notifPushLabel')} onChange={(next) => void patch({ push: next })} />}
        </UiRow>
        <UiRow title={t('notifEmailLabel')} desc={t('notifEmailDesc')}>
          {availability === 'loading'
            ? <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
            : <Switch checked={prefs.email} disabled={locked} label={t('notifEmailLabel')} onChange={(next) => void patch({ email: next })} />}
        </UiRow>
      </UiCard>
      {availability === 'unavailable' && <p className="settings-note">{t('notifPrefsUnavailable')}</p>}
      {availability === 'failed' && <p className="settings-note text-error" role="alert">{t('notifPrefsFailed')}</p>}

      {bridge && (
        <>
          <UiSectionLabel>{t('notifThisPhone')}</UiSectionLabel>
          <UiCard>
            <UiRow title={t('notifThisPhoneLabel')} desc={phone ? t(PHONE_TEXT[phone]) : ''}>
              {phone === 'granted' && <span className="ui-chip ui-chip--on">{t('active')}</span>}
              {(phone === 'prompt' || phone === 'unknown') && (
                <button type="button" className="ui-chip" disabled={asking || !user} onClick={() => void enableOnThisPhone()}>
                  {t('notifEnableOnPhone')}
                </button>
              )}
            </UiRow>
          </UiCard>
        </>
      )}

      <UiSectionLabel>{t('notifCategoriesLabel')}</UiSectionLabel>
      <UiCard>
        {NOTIFICATION_CATEGORIES.map((category) => (
          <UiRow key={category} title={t(CATEGORY_TEXT[category].label)} desc={t(CATEGORY_TEXT[category].desc)}>
            <Switch
              checked={!prefs.muted.includes(category)}
              disabled={locked}
              label={t(CATEGORY_TEXT[category].label)}
              onChange={(next) => toggleCategory(category, next)}
            />
          </UiRow>
        ))}
      </UiCard>
      <p className="settings-note">{t('notifCategoriesNote')}</p>

      <UiCard className="mt-4">
        <button type="button" className="ui-list-row" onClick={() => navigate('/notifications')}>
          <Bell className="ui-list-icon" aria-hidden />
          <span className="ui-list-main ui-list-title">{t('notifOpenList')}</span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
      </UiCard>
    </>
  );
}
