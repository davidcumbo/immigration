import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { localeTag } from '../../lib/i18n/language';
import {
  CONFIRMATION_LABEL_KEYS, VIDEO_MODE_LABEL_KEYS, saveService, serviceErrorMessageKey,
  type MyServices, type ServiceConfirmation, type ServiceFields, type ServiceOwner,
} from '../../lib/serviceCatalog';
import { Modal } from '../ui/Modal';
import { UiSegmented } from '../ui/Surface';
import { FormError } from './FormError';
import { OfferField, OfferSection, OfferSwitch } from './OfferKit';
import { ServiceTermsFields } from './ServiceTermsFields';
import { blankDraft, draftFromService, reviewDraft, setFree, type ServiceDraft } from './serviceDraft';

// The owner's service form: what the client sees (title, description), how long a session lasts and
// how long the specialist takes to deliver, what it costs (the terms, shared with a Panfilo.ai quote
// through ServiceTermsFields), how a booking is confirmed, and whether it is a face-to-face video
// session. The form is a presentational shell over serviceDraft.ts, which says what to send; the
// server still judges every value and its refusal lands on the field it names. Drawn in the
// dashboard's dialog form (OfferKit): the platform's Modal, its body and buttons in the kit.

const CONFIRMATIONS: readonly ServiceConfirmation[] = ['manual', 'auto'];
const CONFIRMATION_HINT_KEYS: Record<ServiceConfirmation, string> = {
  manual: 'serviceConfirmManualHint',
  auto: 'serviceConfirmAutoHint',
};
/** The two video choices a service can offer; "off" is the switch being off. */
const VIDEO_CHOICES = ['optional', 'only'] as const;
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
        <div className="dash hubd-offer-foot">
          <button type="button" className="dash-btn" onClick={onClose}>{t('cancel')}</button>
          <button type="button" className="dash-btn dash-btn--ink" disabled={blocked} onClick={submit}>
            {t(resubmitting ? 'serviceResubmit' : 'save')}
          </button>
        </div>
      }
    >
      <div className="dash hubd-offer">
        {service?.status === 'rejected' && service.adminMessage && (
          <p className="hubd-offer-reason hubd-offer-reason--dialog text-error">
            {/* A function replacement: the moderator's text is inserted as written, `$&` and all. */}
            {t('serviceAdminMessage').replace('{message}', () => service.adminMessage ?? '')}
          </p>
        )}
        {refusal && !refusal.field && <FormError message={t(refusal.key)} />}
        {revisionWarning && <FormError message={t('serviceEditWarning')} />}

        <OfferSection title={t('serviceSectionInfo')}>
          <OfferField label={`${t('serviceTitle')} *`}>
            <input
              className="dash-input"
              required
              aria-required="true"
              aria-invalid={messageFor('title') ? true : undefined}
              value={draft.title}
              onChange={(event) => edit({ title: event.target.value })}
              onBlur={() => visit('title')}
            />
          </OfferField>
          <FormError message={messageFor('title')} />
          <OfferField label={t('serviceDescriptionLabel')}>
            <textarea
              className="dash-textarea"
              rows={4}
              aria-invalid={messageFor('description') ? true : undefined}
              value={draft.description}
              onChange={(event) => edit({ description: event.target.value })}
            />
          </OfferField>
          <p className="hubd-offer-hint">{t('serviceDescriptionCount').replace('{count}', String(descriptionLength)).replace('{max}', String(DESCRIPTION_MAX))}</p>
          <FormError message={messageFor('description')} />
          <OfferField label={t('serviceIncludes')}>
            <textarea
              className="dash-textarea"
              rows={3}
              aria-invalid={messageFor('includes') ? true : undefined}
              value={draft.includesText}
              onChange={(event) => edit({ includesText: event.target.value })}
            />
          </OfferField>
          <p className="hubd-offer-hint">{t('helpIncludes')}</p>
          <FormError message={messageFor('includes')} />
          <OfferField label={t('serviceExcludes')}>
            <textarea
              className="dash-textarea"
              rows={3}
              aria-invalid={messageFor('excludes') ? true : undefined}
              value={draft.excludesText}
              onChange={(event) => edit({ excludesText: event.target.value })}
            />
          </OfferField>
          <p className="hubd-offer-hint">{t('helpExcludes')}</p>
          <FormError message={messageFor('excludes')} />
          <OfferField label={t('requirements')}>
            <textarea
              className="dash-textarea"
              rows={3}
              aria-invalid={messageFor('requirements') ? true : undefined}
              value={draft.requirementsText}
              onChange={(event) => edit({ requirementsText: event.target.value })}
            />
          </OfferField>
          <FormError message={messageFor('requirements')} />
        </OfferSection>

        <ServiceTermsFields draft={draft} onEdit={edit} onFree={setPriceFree} currencies={currencies} messageFor={messageFor} locale={locale} />

        <OfferSection title={t('serviceSectionBooking')}>
          <UiSegmented
            semantics="radiogroup"
            label={t('serviceConfirmation')}
            options={CONFIRMATIONS}
            value={draft.confirmation}
            onChange={(confirmation) => edit({ confirmation })}
            renderLabel={(value) => t(CONFIRMATION_LABEL_KEYS[value])}
          />
          <p className="hubd-offer-hint">{t(CONFIRMATION_HINT_KEYS[draft.confirmation])}</p>
          <FormError message={messageFor('confirmation')} />
        </OfferSection>

        <OfferSection title={t('serviceSectionVideo')} disabled={!videoAvailable}>
          <OfferSwitch
            title={t('serviceVideoSwitch')}
            desc={t('serviceVideoSwitchHint')}
            checked={videoOn}
            onChange={(next) => edit({ videoMode: next ? 'optional' : 'off' })}
          />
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
          {!videoAvailable && <p className="hubd-offer-hint">{t('serviceVideoUnavailable')}</p>}
          <FormError message={messageFor('videoMode')} />
        </OfferSection>

        <OfferSection title={t('serviceSectionVisibility')}>
          <OfferSwitch title={t('servicePausedSwitch')} desc={t('servicePausedHint')} checked={draft.paused} onChange={(paused) => edit({ paused })} />
        </OfferSection>
      </div>
    </Modal>
  );
}
