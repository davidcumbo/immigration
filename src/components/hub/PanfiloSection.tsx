import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { addLocalDays, fillCopy } from '../../lib/bookingTime';
import { invalidateScheduling } from '../../lib/bookings';
import { panfiloErrorKey } from '../../lib/panfiloHints';
import { declineOpenPanfiloRequests } from '../../lib/panfiloHub';
import {
  fetchPanfiloMode, savePanfiloMode, type PanfiloMode, type PanfiloModePatch, type PanfiloReadiness,
} from '../../lib/panfiloMode';
import type { HubSection } from '../../lib/professionalHub';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Switch } from '../ui/Switch';
import { UiCard, UiField, UiRow } from '../ui/Surface';
import { formatDate } from '../relocation/format';
import { HubButton, HubCard, RowSkeletons, SectionHeading } from './HubPrimitives';
import { FormError } from './FormError';
import { PanfiloInbox } from './PanfiloInbox';

/**
 * Hub › Panfilo.ai: the specialist's Modo PANFILO.ai — on by default, theirs to switch off, limit or
 * pause (supabase/migrations/20261029100000_panfilo_mode.sql) — and, under it, the requests
 * Panfilo.ai sent them for a member (PanfiloInbox). The mode is for verified specialists (the
 * owner, 2026-10-29): an unverified page is told so and sent to ask for the seal; a page that cannot
 * take bookings is told why; every other page sees its inbox, because a request already received
 * stays answerable while the mode is paused or off.
 *
 * What it shows is the server's: why requests can or cannot reach the page (readiness), the day the
 * pause window starts on (the page's own, not the device's), and every value after a save is the
 * server's answer — never an optimistic flip. The switches save at once; the weekly capacity and the
 * pause are a draft with a Save button, reported through `onDirtyChange` so the Hub asks before
 * leaving them unsaved — which is why the readiness actions move through the Hub (`onNavigate`) too.
 * Switching the mode off leaves the live requests answerable and the proposals already sent standing;
 * the server's count of them — new and answered — is offered for declining at once, which also
 * withdraws those proposals: a second, explicit call the specialist confirms.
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
  // How many requests are still live (new and answered), as the inbox last read them from the server.
  const [openCount, setOpenCount] = useState(0);
  // The count offered for declining after the mode went off; null while nothing is offered.
  const [declinePrompt, setDeclinePrompt] = useState<number | null>(null);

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
      if (patch.enabled === false && openCount > 0) setDeclinePrompt(openCount);
    },
    onError: (error) => setRefusal(panfiloErrorKey(error)),
  });

  const declineOpen = useMutation({
    mutationFn: declineOpenPanfiloRequests,
    onMutate: () => setRefusal(null),
    onSuccess: () => {
      setDeclinePrompt(null);
      void invalidateScheduling(queryClient, viewerId);
    },
    onError: (error) => {
      setDeclinePrompt(null);
      setRefusal(panfiloErrorKey(error));
    },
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
  // A request already received stays answerable while the mode is paused or off; only a page the
  // mode is not for (unverified) or that cannot take bookings has nothing to answer.
  const inboxShown = data.readiness !== 'unverified' && data.readiness !== 'unavailable';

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

      {inboxShown && <PanfiloInbox requestsOpen={data.requestsOpen} onOpenCount={setOpenCount} />}

      <ConfirmDialog
        open={declinePrompt !== null}
        title={t('panfiloModeOffTitle')}
        message={fillCopy(t(declinePrompt === 1 ? 'panfiloModeOffDeclineOpenOne' : 'panfiloModeOffDeclineOpenMany'), { n: String(declinePrompt ?? 0) })}
        confirmLabel={t(declinePrompt === 1 ? 'panfiloRequestDecline' : 'panfiloModeOffDeclineAll')}
        cancelLabel={t(declinePrompt === 1 ? 'panfiloModeOffKeepOpenOne' : 'panfiloModeOffKeepOpen')}
        busy={declineOpen.isPending}
        onConfirm={() => declineOpen.mutate()}
        onCancel={() => setDeclinePrompt(null)}
      />
    </div>
  );
}
