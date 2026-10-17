import React, { useId, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Globe } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { WorkerApiError, mentoringApi } from '../../lib/socialApi';
import { mentoringUpcomingKey, useMentoringUpcoming } from '../../lib/mentoring';
import { HubButton, HubCard } from '../hub/HubPrimitives';

/** The device's zone — what the owner almost always means; an empty string when the runtime cannot say. */
function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

/** The browser's IANA list for the datalist; the database is still the judge (pg_timezone_names). */
function supportedTimeZones(): string[] {
  try {
    return typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  } catch {
    return [];
  }
}

/**
 * The business's time zone, at the top of the Hub's schedule. A booking is a naive local date and
 * time; without the zone the database cannot place it on the clock, so a business with none has
 * no video sessions at all (fail closed) — this card is how the owner sets it. With no zone it
 * explains and offers the device's own; with one it shows it and offers to change it. Saved
 * through the Worker (hub_set_timezone validates the name and moves the future sessions).
 */
export function TimezoneCard({ timeZone }: { timeZone: string | null }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const { enabled } = useMentoringUpcoming();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => timeZone ?? deviceTimeZone());
  const [error, setError] = useState<string | null>(null);
  const listId = useId();
  const zones = useMemo(supportedTimeZones, []);

  const save = useMutation({
    mutationFn: (zone: string) => mentoringApi.setTimezone(zone),
    onSuccess: () => {
      setError(null);
      setEditing(false);
      // The Hub's business row carries the zone, and the sessions exist from this moment.
      void queryClient.invalidateQueries({ queryKey: ['business-profile', user?.id] });
      void queryClient.invalidateQueries({ queryKey: mentoringUpcomingKey(user?.id ?? '') });
      addToast(t('mentoringTimezoneSaved'), 'success');
    },
    onError: (err) => {
      if (err instanceof WorkerApiError && err.status === 400) setError(t('mentoringTimezoneInvalid'));
      else if (err instanceof WorkerApiError && err.status === 429) setError(t('mentoringRateLimited').replace('{seconds}', String(err.retryAfterSeconds ?? 60)));
      else setError(t('mentoringTimezoneError'));
    },
  });

  // Nothing while the feature is off: the schedule reads as it always did.
  if (!enabled) return null;

  const showForm = editing || !timeZone;
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const zone = value.trim();
    if (!zone) return;
    save.mutate(zone);
  };

  return (
    <HubCard className="p-3 sm:p-4 space-y-3">
      <div className="flex items-center gap-2 text-accent">
        <Globe size={14} aria-hidden="true" />
        <span className="text-xs font-bold text-muted-foreground">{t('mentoringTimezoneTitle')}</span>
      </div>
      {showForm ? (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-xs font-semibold text-muted-foreground">{t('mentoringTimezoneExplain')}</p>
          <label className="block">
            <span className="sr-only">{t('mentoringTimezoneLabel')}</span>
            <input
              className="ui-input"
              list={listId}
              value={value}
              onChange={(event) => { setValue(event.target.value); setError(null); }}
              placeholder="Europe/Lisbon"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={64}
              aria-invalid={error ? 'true' : undefined}
            />
          </label>
          <datalist id={listId}>
            {zones.map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          {error && <p className="text-xs font-semibold text-error">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {/* The Hub's primary pill is white on blue; lettering on the blue is black and bold (AGENTS.md), like the Join button beside it. */}
            <HubButton type="submit" variant="primary" className="!font-bold !text-black" disabled={save.isPending || !value.trim()}>
              {t('mentoringTimezoneSave')}
            </HubButton>
            {timeZone && (
              <HubButton disabled={save.isPending} onClick={() => { setEditing(false); setError(null); setValue(timeZone); }}>
                {t('cancel')}
              </HubButton>
            )}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-foreground break-words">{timeZone}</p>
          <HubButton onClick={() => { setValue(timeZone); setEditing(true); }}>{t('mentoringTimezoneChange')}</HubButton>
        </div>
      )}
    </HubCard>
  );
}

export default TimezoneCard;
