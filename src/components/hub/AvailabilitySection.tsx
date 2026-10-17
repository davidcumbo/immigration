import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { invalidateScheduling } from '../../lib/bookings';
import { supportedTimeZones, viewerTimeZone } from '../../lib/bookingTime';
import {
  availabilityErrorMessageKey, describeWeeklyRules, fetchAvailability, isAvailabilityDirty, saveAvailability, weekdayLabels,
  type Availability, type AvailabilityConflict, type AvailabilityInput,
} from '../../lib/availability';
import { localeTag } from '../../lib/i18n/language';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { EmptyState, HubButton, HubCard, RowSkeletons, SectionHeading } from './HubPrimitives';
import { FormError } from './FormError';
import { BookingRulesEditor } from './availability/BookingRulesEditor';
import { DaysOffEditor } from './availability/DaysOffEditor';
import { TimeZoneField } from './availability/TimeZoneField';
import { WeeklyHoursEditor } from './availability/WeeklyHoursEditor';
import {
  draftFromAvailability, draftIsValid, localDateIn, validateAvailabilityDraft, zonesIncluding,
} from './availability/availabilityDraft';

/**
 * Hub › Horário: the one weekly schedule every service books inside — the business zone, the open
 * hours, the days off and the booking rules. Saving is never blocked by what it would move: the answer
 * lists the bookings that now fall outside the schedule, and the specialist decides what to do with them.
 *
 * The section reports its unsaved edits through `onDirtyChange`, so the Hub asks before leaving it, and a
 * beforeunload prompt covers closing the tab.
 */
export function AvailabilitySection({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';
  const locale = localeTag(language);
  const zones = useMemo(() => supportedTimeZones(), []);
  // null until the specialist edits: the form then shows the saved schedule, which is what the server holds.
  const [draft, setDraft] = useState<AvailabilityInput | null>(null);
  const [conflicts, setConflicts] = useState<AvailabilityConflict[]>([]);
  const [refusal, setRefusal] = useState<{ key: string } | null>(null);

  const { data, isError } = useQuery<Availability>({
    queryKey: queryKeys.bookings.availability(viewerId),
    queryFn: fetchAvailability,
    enabled: viewerId !== '',
    ...sensitiveQueryOptions(),
  });

  // What the editor opens on: the saved schedule, on the device's zone when none is saved yet. It is
  // the clean state, so opening the section is not an unsaved edit.
  const baseline = useMemo(() => (data ? draftFromAvailability(data, viewerTimeZone()) : null), [data]);
  const current: AvailabilityInput | null = draft ?? baseline;
  // "Today" is the calendar of the zone being edited, so a day off that already ended is refused in place.
  const today = localDateIn(current?.timeZone ?? 'UTC', new Date());
  const errors = current ? validateAvailabilityDraft(current, today) : null;
  const dirty = baseline !== null && current !== null && isAvailabilityDirty(baseline, current);
  const zoneOptions = useMemo(() => (baseline ? zonesIncluding(zones, baseline.timeZone) : zones), [zones, baseline]);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useMutation({
    mutationFn: (input: AvailabilityInput) => saveAvailability(input),
    onSuccess: (result) => {
      // The server's answer is the schedule now: the form takes it, and the scheduling caches follow.
      queryClient.setQueryData(queryKeys.bookings.availability(viewerId), result.availability);
      setDraft(null);
      setConflicts(result.conflicts);
      void invalidateScheduling(queryClient, viewerId);
    },
    onError: (error) => setRefusal(availabilityErrorMessageKey(error)),
  });

  if (isError) {
    return <EmptyState icon={<AlertCircle size={16} />} title={t('hubLoadError')} />;
  }
  if (!current || !errors) {
    return <RowSkeletons count={3} />;
  }

  const edit = (next: AvailabilityInput) => {
    setRefusal(null);
    setConflicts([]);
    setDraft(next);
  };
  const change = (patch: Partial<AvailabilityInput>) => edit({ ...current, ...patch });
  const saveEnabled = dirty && draftIsValid(errors) && !save.isPending;
  const labels = weekdayLabels(locale);

  return (
    <div className="space-y-4">
      <SectionHeading title={t('hubNavAvailability')} description={t('availabilityDesc')} />

      {data && !data.ready && (
        <HubCard className="p-3 sm:p-4">
          <p className="ui-row-desc">{t('availabilitySetupDesc')}</p>
        </HubCard>
      )}

      <HubCard className="space-y-3 p-3 sm:p-4">
        <TimeZoneField
          value={current.timeZone}
          zones={zoneOptions}
          error={errors.timeZone ? t(errors.timeZone) : null}
          onChange={(timeZone) => change({ timeZone })}
        />
      </HubCard>

      <HubCard className="space-y-2 p-3 sm:p-4">
        <p className="ui-row-title">{t('availabilityWeeklyTitle')}</p>
        <p className="ui-row-desc">
          {current.rules.length > 0 ? `${describeWeeklyRules(current.rules, locale, t)} (${current.timeZone})` : describeWeeklyRules(current.rules, locale, t)}
        </p>
        <WeeklyHoursEditor
          rules={current.rules}
          dayErrors={errors.rules.byDay}
          labels={labels}
          onChange={(rules) => change({ rules })}
        />
        <FormError message={errors.rules.total ? t(errors.rules.total) : null} />
      </HubCard>

      <HubCard className="space-y-3 p-3 sm:p-4">
        <p className="ui-row-title">{t('availabilityDaysOffTitle')}</p>
        <DaysOffEditor
          timeOff={current.timeOff}
          errors={errors.timeOff}
          today={today}
          locale={locale}
          onChange={(timeOff) => change({ timeOff })}
        />
      </HubCard>

      <HubCard className="space-y-3 p-3 sm:p-4">
        <p className="ui-row-title">{t('availabilityRulesTitle')}</p>
        <BookingRulesEditor
          settings={current.settings}
          maxAdvanceError={errors.maxAdvanceDays ? t(errors.maxAdvanceDays) : null}
          locale={locale}
          onChange={(settings) => change({ settings })}
        />
      </HubCard>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <HubButton variant="primary" disabled={!saveEnabled} onClick={() => save.mutate(current)}>
          {t('save')}
        </HubButton>
        {dirty && <p className="ui-card-hint">{t('availabilityUnsaved')}</p>}
      </div>
      <FormError message={refusal ? t(refusal.key) : null} />
      {conflicts.length > 0 && (
        <p role="alert" className="text-xs font-semibold text-error">
          {t('availabilityConflicts').replace('{count}', String(conflicts.length))}{' '}
          <Link to="/dashboard?section=schedule" className="underline">{t('availabilityConflictsLink')}</Link>
        </p>
      )}
    </div>
  );
}

export default AvailabilitySection;
