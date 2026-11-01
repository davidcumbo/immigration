import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { DashCard, DashGrid, DashPage, DashTabs } from '../../dashboard/DashKit';
import '../../dashboard/hub-agenda.css';
import { FormError } from './FormError';
import { HubLoadError } from './HubLoadError';
import { BookingRulesEditor } from './availability/BookingRulesEditor';
import { DaysOffEditor } from './availability/DaysOffEditor';
import { TimeZoneField } from './availability/TimeZoneField';
import { WeeklyHoursEditor } from './availability/WeeklyHoursEditor';
import {
  AVAILABILITY_TOPICS, draftFromAvailability, firstTopicWithError, localDateIn, topicErrorCounts, validateAvailabilityDraft,
  zonesIncluding, type AvailabilityTopic,
} from './availability/availabilityDraft';

/** The tab of each topic is named by the title its block had before the page had tabs. */
const TOPIC_LABELS: Record<AvailabilityTopic, string> = {
  weekly: 'availabilityWeeklyTitle',
  daysOff: 'availabilityDaysOffTitle',
  rules: 'availabilityRulesTitle',
};

/**
 * Hub › Horário: the one weekly schedule every service books inside — the business zone, the open
 * hours, the days off and the booking rules, one tab each. Saving is never blocked by what it would
 * move: the answer lists the bookings that now fall outside the schedule, and the specialist decides
 * what to do with them.
 *
 * ONE draft holds the whole page, here and not in a tab, and every tab stays mounted (the one not shown
 * is hidden), so going from a tab to another never loses an edit, nor a half-written day off. ONE Save
 * sits under the tabs. A mistake in a tab that is not showing is marked on its tab; Save with one takes
 * the specialist to the first tab that has one instead of saving.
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
  const ids = useId();
  const tabsBox = useRef<HTMLDivElement>(null);
  const panelsBox = useRef<HTMLDivElement>(null);
  // The weekly hours open first: they are what the page is for.
  const [topic, setTopic] = useState<AvailabilityTopic>('weekly');
  // Counts the times Save took the specialist to a mistake, so the page scrolls to it each time.
  const [reveal, setReveal] = useState(0);
  // null until the specialist edits: the form then shows the saved schedule, which is what the server holds.
  const [draft, setDraft] = useState<AvailabilityInput | null>(null);
  const [conflicts, setConflicts] = useState<AvailabilityConflict[]>([]);
  const [refusal, setRefusal] = useState<{ key: string } | null>(null);

  const { data, isError, refetch } = useQuery<Availability>({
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

  // The tab chosen comes into view in the strip (sideways only: scrollIntoView would move the page as well).
  useEffect(() => {
    const strip = tabsBox.current?.querySelector('nav');
    const chosen = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !chosen) return;
    const room = 12;
    if (chosen.offsetLeft < strip.scrollLeft + room) strip.scrollLeft = chosen.offsetLeft - room;
    else if (chosen.offsetLeft + chosen.offsetWidth > strip.scrollLeft + strip.clientWidth - room) {
      strip.scrollLeft = chosen.offsetLeft + chosen.offsetWidth - strip.clientWidth + room;
    }
  }, [topic]);

  // Save took the specialist to a tab with a mistake: the first message of that tab comes into view.
  useEffect(() => {
    if (reveal === 0) return;
    panelsBox.current?.querySelector('[role="tabpanel"]:not([hidden]) [role="alert"]')?.scrollIntoView?.({ block: 'center' });
  }, [reveal]);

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

  if (isError || !current || !errors) {
    return (
      <DashPage className="hubd-agenda">
        <DashGrid>
          <DashCard span={12} title={t('hubNavAvailability')} description={t('availabilityDesc')}>
            {isError ? <HubLoadError onRetry={() => void refetch()} /> : <div className="dash-skeleton" style={{ height: 260 }} />}
          </DashCard>
        </DashGrid>
      </DashPage>
    );
  }

  const edit = (next: AvailabilityInput) => {
    setRefusal(null);
    setConflicts([]);
    setDraft(next);
  };
  const change = (patch: Partial<AvailabilityInput>) => edit({ ...current, ...patch });
  const labels = weekdayLabels(locale);
  const counts = topicErrorCounts(errors);
  const onSave = () => {
    const blocked = firstTopicWithError(errors);
    if (blocked === null) {
      save.mutate(current);
      return;
    }
    setTopic(blocked);
    setReveal((times) => times + 1);
  };

  const panels: Record<AvailabilityTopic, ReactNode> = {
    weekly: (
      <>
        <TimeZoneField
          value={current.timeZone}
          zones={zoneOptions}
          error={errors.timeZone ? t(errors.timeZone) : null}
          onChange={(timeZone) => change({ timeZone })}
        />
        <p className="hubd-hint">
          {current.rules.length > 0 ? `${describeWeeklyRules(current.rules, locale, t)} (${current.timeZone})` : describeWeeklyRules(current.rules, locale, t)}
        </p>
        <WeeklyHoursEditor
          rules={current.rules}
          dayErrors={errors.rules.byDay}
          labels={labels}
          onChange={(rules) => change({ rules })}
        />
        <FormError message={errors.rules.total ? t(errors.rules.total) : null} />
      </>
    ),
    daysOff: (
      <DaysOffEditor
        timeOff={current.timeOff}
        errors={errors.timeOff}
        today={today}
        locale={locale}
        onChange={(timeOff) => change({ timeOff })}
      />
    ),
    rules: (
      <BookingRulesEditor
        settings={current.settings}
        maxAdvanceError={errors.maxAdvanceDays ? t(errors.maxAdvanceDays) : null}
        locale={locale}
        onChange={(settings) => change({ settings })}
      />
    ),
  };

  return (
    <DashPage className="hubd-agenda">
      <DashGrid>
        {data && !data.ready && (
          <DashCard span={12} index={0}>
            <ul className="dash-rows">
              <li className="dash-row">
                <AlertCircle className="h-4 w-4 shrink-0" style={{ color: 'var(--dash-accent)' }} aria-hidden="true" />
                <span className="dash-row-main dash-row-title dash-row-title--wrap">{t('availabilitySetupDesc')}</span>
              </li>
            </ul>
          </DashCard>
        )}

        <DashCard span={12} index={1} title={t('hubNavAvailability')} description={t('availabilityDesc')}>
          <div className="hubd-tabs" ref={tabsBox}>
            <DashTabs label={t('hubNavAvailability')} role="tablist">
              {AVAILABILITY_TOPICS.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`${ids}-tab-${id}`}
                  aria-selected={topic === id}
                  aria-controls={`${ids}-panel-${id}`}
                  className="dash-tab"
                  onClick={() => setTopic(id)}
                >
                  {t(TOPIC_LABELS[id])}
                  {topic !== id && counts[id] > 0 && (
                    <span className="hubd-tab-alert" role="img" aria-label={`${counts[id]} ${t('availabilityTabNeedsFix')}`}>{counts[id]}</span>
                  )}
                </button>
              ))}
            </DashTabs>
          </div>

          <div ref={panelsBox}>
            {AVAILABILITY_TOPICS.map((id) => (
              <div
                key={id}
                role="tabpanel"
                id={`${ids}-panel-${id}`}
                aria-labelledby={`${ids}-tab-${id}`}
                hidden={topic !== id}
                className="hubd-panel"
              >
                {panels[id]}
              </div>
            ))}
          </div>

          <div className="hubd-savebar">
            <button type="button" className="dash-btn dash-btn--ink" disabled={!dirty || save.isPending} onClick={onSave}>
              {save.isPending ? t('saving') : t('save')}
            </button>
            {dirty && <p className="hubd-hint">{t('availabilityUnsaved')}</p>}
          </div>
          <FormError message={refusal ? t(refusal.key) : null} />
          {conflicts.length > 0 && (
            <p role="alert" className="text-xs font-semibold text-error">
              {t('availabilityConflicts').replace('{count}', String(conflicts.length))}{' '}
              <Link to="/dashboard?section=schedule" className="hubd-link">{t('availabilityConflictsLink')}</Link>
            </p>
          )}
        </DashCard>
      </DashGrid>
    </DashPage>
  );
}

export default AvailabilitySection;
