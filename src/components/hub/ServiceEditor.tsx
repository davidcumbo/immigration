import React, { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { localeTag } from '../../lib/i18n/language';
import {
  CONFIRMATION_LABEL_KEYS, SESSION_MINUTE_OPTIONS, VIDEO_MODE_LABEL_KEYS, formatSession, saveService, serviceErrorMessageKey,
  type MyServices, type ServiceConfirmation, type ServiceFields, type ServiceOwner, type TurnaroundUnit,
} from '../../lib/serviceCatalog';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';
import { UiChips, UiField, UiRow, UiSegmented } from '../ui/Surface';
import { HubButton } from './HubPrimitives';
import { FormError } from './FormError';
import { blankDraft, draftFromService, reviewDraft, setFree, type ServiceDraft } from './serviceDraft';

// The owner's service form: what the client sees (title, description), how long a session lasts and
// how long the specialist takes to deliver, what it costs, how a booking is confirmed, and whether it
// is a face-to-face video session. The form is a presentational shell over serviceDraft.ts, which says
// what to send; the server still judges every value and its refusal lands on the field it names.

const CONFIRMATIONS: readonly ServiceConfirmation[] = ['manual', 'auto'];
const CONFIRMATION_HINT_KEYS: Record<ServiceConfirmation, string> = {
  manual: 'serviceConfirmManualHint',
  auto: 'serviceConfirmAutoHint',
};
/** The two video choices a service can offer; "off" is the switch being off. */
const VIDEO_CHOICES = ['optional', 'only'] as const;
const TURNAROUND_UNITS: readonly TurnaroundUnit[] = ['days', 'weeks', 'months'];
const TURNAROUND_UNIT_KEYS: Record<TurnaroundUnit, string> = {
  days: 'serviceUnitDays',
  weeks: 'serviceUnitWeeks',
  months: 'serviceUnitMonths',
};
const DESCRIPTION_MAX = 2000;

type Refusal = { key: string; field?: keyof ServiceFields };

/**
 * The create-or-edit dialog. A rejected service is resubmitted from here, and the button says so: it
 * waits for a change to the content, since only a change sends the service back to review.
 */
export function ServiceEditor({ service, myServices, onClose }: {
  /** The service being edited, or null to create one. */
  service: ServiceOwner | null;
  myServices: MyServices;
  onClose: () => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const locale = localeTag(language);
  const { currencies, videoAvailable } = myServices;

  const [draft, setDraft] = useState<ServiceDraft>(() => (service ? draftFromService(service) : blankDraft()));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // A new service opens empty: a field says what is wrong with it once the specialist has been
  // there (typed in it or left it), never before. An edited service's values are shown as they are.
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  const visit = (...fields: string[]) => setVisited((current) => new Set([...current, ...fields]));
  const review = reviewDraft(draft, service, currencies);
  const resubmitting = service?.status === 'rejected';
  const revisionWarning = service?.status === 'active' && (review.input.title !== undefined || review.input.description !== undefined);

  // The field's message: what the editor found wrong before sending, else what the server refused.
  const messageFor = (field: keyof ServiceFields): string | null => {
    const reviewed = service !== null || visited.has(field) ? review.errors[field] : undefined;
    const key = reviewed ?? (refusal?.field === field ? refusal.key : undefined);
    return key ? t(key) : null;
  };

  const edit = (patch: Partial<ServiceDraft>) => {
    setRefusal(null);
    visit(...Object.keys(patch));
    setDraft((current) => ({ ...current, ...patch }));
  };
  const setPriceFree = (free: boolean) => {
    setRefusal(null);
    visit('price', 'currency');
    setDraft((current) => setFree(current, free, currencies));
  };

  // Creating a service is not idempotent, and `isPending` reaches the button a render late: a double
  // click would send two creates. The ref closes the door synchronously, on the first click.
  const inFlight = useRef(false);
  const save = useMutation({
    mutationFn: (): Promise<ServiceOwner> => {
      if (service) return saveService(service.id, review.input);
      // A create always carries its title: reviewDraft sends every field, and the button waits for a valid one.
      return saveService(null, { ...review.input, title: review.input.title ?? '' });
    },
    onSuccess: (saved) => {
      void invalidateScheduling(queryClient, user?.id ?? '');
      // A service that went back to review says so, the same words as a first submission.
      addToast(t(saved.status === 'pending' ? 'serviceSubmittedToast' : 'serviceSavedToast'), 'success');
      onClose();
    },
    onError: (error) => setRefusal(serviceErrorMessageKey(error)),
    onSettled: () => {
      inFlight.current = false;
    },
  });
  const submit = () => {
    if (inFlight.current) return;
    inFlight.current = true;
    save.mutate();
  };

  const blocked = save.isPending
    || Object.keys(review.errors).length > 0
    || review.unchanged
    || (resubmitting && !review.contentChanged);
  const videoOn = draft.videoMode !== 'off';
  const descriptionLength = Array.from(draft.description.trim()).length;

  return (
    <Modal
      title={t(service ? 'serviceEditorEdit' : 'serviceEditorNew')}
      onClose={onClose}
      footer={
        <>
          <HubButton onClick={onClose}>{t('cancel')}</HubButton>
          <HubButton variant="primary" disabled={blocked} onClick={submit}>
            {t(resubmitting ? 'serviceResubmit' : 'save')}
          </HubButton>
        </>
      }
    >
      <div className="space-y-5">
        {service?.status === 'rejected' && service.adminMessage && (
          <p className="text-xs font-semibold text-muted-foreground">
            {/* A function replacement: the moderator's text is inserted as written, `$&` and all. */}
            {t('serviceAdminMessage').replace('{message}', () => service.adminMessage ?? '')}
          </p>
        )}
        {refusal && !refusal.field && <FormError message={t(refusal.key)} />}
        {revisionWarning && <FormError message={t('serviceEditWarning')} />}

        <fieldset className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionInfo')}</legend>
          <UiField label={`${t('serviceTitle')} *`}>
            <input
              required
              aria-required="true"
              aria-invalid={messageFor('title') ? true : undefined}
              value={draft.title}
              onChange={(event) => edit({ title: event.target.value })}
              onBlur={() => visit('title')}
            />
          </UiField>
          <FormError message={messageFor('title')} />
          <UiField label={t('serviceDescriptionLabel')}>
            <textarea
              rows={4}
              aria-invalid={messageFor('description') ? true : undefined}
              value={draft.description}
              onChange={(event) => edit({ description: event.target.value })}
            />
          </UiField>
          <p className="ui-card-hint">{t('serviceDescriptionCount').replace('{count}', String(descriptionLength)).replace('{max}', String(DESCRIPTION_MAX))}</p>
          <FormError message={messageFor('description')} />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionSession')}</legend>
          <UiChips
            mode="single"
            label={t('serviceSessionLength')}
            options={SESSION_MINUTE_OPTIONS.map(String)}
            selected={[String(draft.sessionMinutes)]}
            renderLabel={(value) => formatSession(Number(value), locale)}
            onToggle={(value) => {
              const minutes = SESSION_MINUTE_OPTIONS.find((option) => String(option) === value);
              if (minutes) edit({ sessionMinutes: minutes });
            }}
          />
          <FormError message={messageFor('sessionMinutes')} />
          <UiField label={t('serviceTurnaround')}>
            <div className="grid grid-cols-2 gap-2">
              <input
                inputMode="numeric"
                aria-label={t('serviceTurnaround')}
                aria-invalid={messageFor('turnaroundValue') ? true : undefined}
                value={draft.turnaroundValue}
                placeholder="—"
                onChange={(event) => edit({ turnaroundValue: event.target.value })}
              />
              <select
                aria-label={t('serviceTurnaroundUnit')}
                value={draft.turnaroundUnit}
                onChange={(event) => {
                  const unit = TURNAROUND_UNITS.find((option) => option === event.target.value);
                  if (unit) edit({ turnaroundUnit: unit });
                }}
              >
                {TURNAROUND_UNITS.map((unit) => (
                  <option key={unit} value={unit}>{t(TURNAROUND_UNIT_KEYS[unit])}</option>
                ))}
              </select>
            </div>
          </UiField>
          <FormError message={messageFor('turnaroundValue') ?? messageFor('turnaroundUnit')} />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionPrice')}</legend>
          <UiRow title={t('serviceFree')} desc={t('serviceFreeHint')}>
            <Switch checked={draft.free} label={t('serviceFree')} onChange={setPriceFree} />
          </UiRow>
          {!draft.free && (
            <div className="grid grid-cols-2 gap-2">
              <UiField label={t('serviceValue')}>
                <input
                  inputMode="decimal"
                  aria-invalid={messageFor('price') ? true : undefined}
                  value={draft.price}
                  onChange={(event) => edit({ price: event.target.value })}
                />
              </UiField>
              <UiField label={t('serviceCurrency')}>
                <select
                  aria-invalid={messageFor('currency') ? true : undefined}
                  value={draft.currency ?? ''}
                  onChange={(event) => edit({ currency: event.target.value === '' ? null : event.target.value })}
                >
                  {draft.currency === null && <option value="">{t('serviceChooseCurrency')}</option>}
                  {currencies.map((currency) => (
                    <option key={currency.code} value={currency.code}>{`${currency.code} · ${currency.name}`}</option>
                  ))}
                </select>
              </UiField>
            </div>
          )}
          <FormError message={messageFor('price') ?? messageFor('currency')} />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionBooking')}</legend>
          <UiSegmented
            semantics="radiogroup"
            label={t('serviceConfirmation')}
            options={CONFIRMATIONS}
            value={draft.confirmation}
            onChange={(confirmation) => edit({ confirmation })}
            renderLabel={(value) => t(CONFIRMATION_LABEL_KEYS[value])}
          />
          <p className="ui-card-hint">{t(CONFIRMATION_HINT_KEYS[draft.confirmation])}</p>
          <FormError message={messageFor('confirmation')} />
        </fieldset>

        <fieldset disabled={!videoAvailable} className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionVideo')}</legend>
          <UiRow title={t('serviceVideoSwitch')} desc={t('serviceVideoSwitchHint')}>
            <Switch
              checked={videoOn}
              label={t('serviceVideoSwitch')}
              onChange={(next) => edit({ videoMode: next ? 'optional' : 'off' })}
            />
          </UiRow>
          {videoOn && (
            <UiSegmented
              semantics="radiogroup"
              label={t('serviceVideoChoice')}
              options={VIDEO_CHOICES}
              value={draft.videoMode === 'only' ? 'only' : 'optional'}
              onChange={(videoMode) => edit({ videoMode })}
              renderLabel={(value) => t(VIDEO_MODE_LABEL_KEYS[value])}
            />
          )}
          {!videoAvailable && <p className="ui-card-hint">{t('serviceVideoUnavailable')}</p>}
          <FormError message={messageFor('videoMode')} />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="ui-row-title mb-2">{t('serviceSectionVisibility')}</legend>
          <UiRow title={t('servicePausedSwitch')} desc={t('servicePausedHint')}>
            <Switch checked={draft.paused} label={t('servicePausedSwitch')} onChange={(paused) => edit({ paused })} />
          </UiRow>
        </fieldset>
      </div>
    </Modal>
  );
}
