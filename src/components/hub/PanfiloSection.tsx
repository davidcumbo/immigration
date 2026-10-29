import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { addLocalDays, fillCopy } from '../../lib/bookingTime';
import {
  fetchPanfiloMode, panfiloModeErrorKey, savePanfiloMode, type PanfiloMode, type PanfiloModePatch, type PanfiloReadiness,
} from '../../lib/panfiloMode';
import type { HubSection } from '../../lib/professionalHub';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { Switch } from '../ui/Switch';
import { UiCard, UiEmptyState, UiField, UiRow } from '../ui/Surface';
import { formatDate } from '../relocation/format';
import { HubButton, HubCard, RowSkeletons, SectionHeading } from './HubPrimitives';
import { FormError } from './FormError';

/**
 * Hub › Panfilo.ai: the specialist's Modo PANFILO.ai — on by default, theirs to switch off, limit or
 * pause (supabase/migrations/20261029100000_panfilo_mode.sql). Panfilo.ai will ask them, for a
 * member, the price and length of a consultation only a person can give. The mode is for verified
 * specialists (the owner, 2026-10-29): an unverified page is told so and sent to ask for the seal;
 * until the platform opens requests, the inbox says so.
 *
 * What it shows is the server's: why requests can or cannot reach the page (readiness), the day the
 * pause window starts on (the page's own, not the device's), and every value after a save is the
 * server's answer — never an optimistic flip. The switches save at once; the weekly capacity and the
 * pause are a draft with a Save button, reported through `onDirtyChange` so the Hub asks before
 * leaving them unsaved — which is why the readiness actions move through the Hub (`onNavigate`) too.
 */

const READINESS_KEYS: Readonly<Record<PanfiloReadiness, string>> = {
  ready: 'panfiloReadyBody',
  unverified: 'panfiloUnverifiedBody',
  off: 'panfiloOffBody',
  paused: 'panfiloPausedBody',
  no_schedule: 'panfiloNoScheduleBody',
  unavailable: 'panfiloUnavailableBody',
};

export default function PanfiloSection({ onDirtyChange, onNavigate }: {
  onDirtyChange: (dirty: boolean) => void;
  /** Moves to another Hub section through the Hub, so an unsaved draft is asked about first. */
  onNavigate: (section: HubSection) => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';
  // Null until edited: the fields then show what the server holds.
  const [capacityDraft, setCapacityDraft] = useState<string | null>(null);
  const [pauseDraft, setPauseDraft] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  const { data, isError } = useQuery<PanfiloMode>({
    queryKey: queryKeys.bookings.panfiloMode(viewerId),
    queryFn: fetchPanfiloMode,
    enabled: viewerId !== '',
    ...sensitiveQueryOptions(),
  });

  const save = useMutation({
    mutationFn: (patch: PanfiloModePatch) => savePanfiloMode(patch),
    onMutate: () => setRefusal(null),
    onSuccess: (state, patch) => {
      queryClient.setQueryData(queryKeys.bookings.panfiloMode(viewerId), state);
      // Only the drafts this save carried are settled; a switch save leaves an unsaved edit alone.
      if (patch.weeklyCapacity !== undefined) setCapacityDraft(null);
      if (patch.pausedThrough !== undefined) setPauseDraft(null);
    },
    onError: (error) => setRefusal(panfiloModeErrorKey(error)),
  });

  const capacityText = capacityDraft ?? (data ? String(data.weeklyCapacity) : '');
  const pauseText = pauseDraft ?? data?.pausedThrough ?? '';
  // Parsed once, so "unsaved" and "what to send" agree: "05" over 5 changes nothing, and a draft
  // that does not parse (NaN) is still unsaved.
  const capacity = /^\d{1,2}$/.test(capacityText) ? Number(capacityText) : NaN;
  const capacityChanged = capacityDraft !== null && capacity !== data?.weeklyCapacity;
  const pauseChanged = pauseDraft !== null && pauseDraft !== (data?.pausedThrough ?? '');
  const dirty = data !== undefined && (capacityChanged || pauseChanged);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  if (isError) {
    return <FormError message={t('hubLoadError')} />;
  }
  if (!data) {
    return <RowSkeletons count={3} />;
  }

  // The pause window is the server's: the page's own day and the limit counted in days on it,
  // never the device's clock or zone.
  const today = data.today;
  const lastPauseDay = addLocalDays(today, data.limits.pauseMaxDays);
  const capacityValid = capacity >= data.limits.weeklyCapacityMin && capacity <= data.limits.weeklyCapacityMax;
  const pauseValid = pauseText === '' || (pauseText >= today && pauseText <= lastPauseDay);
  const busy = save.isPending;

  const saveDraft = () => {
    const patch: PanfiloModePatch = {};
    if (capacityChanged) patch.weeklyCapacity = capacity;
    if (pauseChanged) patch.pausedThrough = pauseDraft === '' ? null : pauseDraft;
    save.mutate(patch);
  };

  const readiness = data.readiness === 'paused' && data.pausedThrough
    ? fillCopy(t(READINESS_KEYS.paused), { date: formatDate(data.pausedThrough, language) })
    : t(READINESS_KEYS[data.readiness]);

  return (
    <div className="space-y-4">
      <SectionHeading title={t('hubNavPanfilo')} description={t('panfiloModeDesc')} />

      <HubCard className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
        <p className="min-w-0 flex-1 text-sm font-semibold text-foreground" role="status">{readiness}</p>
        {data.readiness === 'unverified' && (
          <HubButton variant="primary" onClick={() => onNavigate('mypage')}>{t('verifyRequest')}</HubButton>
        )}
        {data.readiness === 'no_schedule' && (
          <HubButton variant="primary" onClick={() => onNavigate('availability')}>{t('agendaSetupAction')}</HubButton>
        )}
      </HubCard>

      <UiCard padded className="space-y-3">
        <UiRow title={t('panfiloModeTitle')} desc={t('panfiloModeSwitchDesc')}>
          <Switch checked={data.enabled} label={t('panfiloModeTitle')} disabled={busy} onChange={(enabled) => save.mutate({ enabled })} />
        </UiRow>
        <UiRow title={t('panfiloAcceptsConsultations')} desc={t('panfiloAcceptsConsultationsDesc')}>
          <Switch
            checked={data.acceptsConsultations}
            label={t('panfiloAcceptsConsultations')}
            disabled={busy}
            onChange={(acceptsConsultations) => save.mutate({ acceptsConsultations })}
          />
        </UiRow>
        <UiRow title={t('panfiloAcceptsDocumentReviews')} desc={t('panfiloAcceptsDocumentReviewsDesc')}>
          <Switch
            checked={data.acceptsDocumentReviews}
            label={t('panfiloAcceptsDocumentReviews')}
            disabled={busy}
            onChange={(acceptsDocumentReviews) => save.mutate({ acceptsDocumentReviews })}
          />
        </UiRow>
      </UiCard>

      <UiCard padded className="space-y-3">
        <UiField label={t('panfiloCapacityLabel')}>
          <input
            type="number"
            className="ui-input"
            inputMode="numeric"
            min={data.limits.weeklyCapacityMin}
            max={data.limits.weeklyCapacityMax}
            step={1}
            value={capacityText}
            aria-invalid={!capacityValid}
            disabled={busy}
            onChange={(event) => { setRefusal(null); setCapacityDraft(event.target.value); }}
          />
        </UiField>
        <p className="ui-card-hint">{t('panfiloCapacityHint')}</p>
        <FormError message={capacityValid ? null : t('panfiloCapacityInvalid')} />

        <UiField label={t('panfiloPauseLabel')}>
          <input
            type="date"
            className="ui-input"
            min={today}
            max={lastPauseDay}
            value={pauseText}
            aria-invalid={!pauseValid}
            disabled={busy}
            onChange={(event) => { setRefusal(null); setPauseDraft(event.target.value); }}
          />
        </UiField>
        <p className="ui-card-hint">{t('panfiloPauseHint')}</p>
        <FormError message={pauseValid ? null : t('panfiloPauseInvalid')} />

        <div className="flex flex-wrap gap-2">
          <HubButton variant="primary" disabled={!dirty || !capacityValid || !pauseValid || busy} onClick={saveDraft}>
            {t('save')}
          </HubButton>
          {data.pausedThrough && (
            <HubButton disabled={busy} onClick={() => save.mutate({ pausedThrough: null })}>
              {t('panfiloPauseClear')}
            </HubButton>
          )}
        </div>
      </UiCard>

      <FormError message={refusal ? t(refusal) : null} />

      {/* The other states already say, in the status line, that no request reaches the page. */}
      {data.readiness === 'ready' && (
        <UiEmptyState icon={<Inbox size={20} />} title={t('panfiloInboxEmptyTitle')} desc={t('panfiloInboxEmptyDesc')} />
      )}
    </div>
  );
}
