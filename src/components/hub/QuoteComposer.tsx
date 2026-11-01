import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { invalidateScheduling } from '../../lib/bookings';
import { shiftWeek, viewerTimeZone, weekRange } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import { serverNow } from '../../lib/mentoring';
import { panfiloErrorKey, panfiloStateMoved } from '../../lib/panfiloHints';
import {
  PANFILO_MODE_LABEL_KEYS, PANFILO_VALIDITY_HOURS, fetchPanfiloSlots, formatProposedTime, panfiloQuoteRefusal, sendPanfiloQuote,
  type PanfiloInboxItem, type PanfiloQuoteMode, type PanfiloQuoteTerms, type PanfiloValidityHours,
} from '../../lib/panfiloHub';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { SERVICE_FIELD_ERROR_KEYS, fetchMyServices, validateServiceInput, type MyServices } from '../../lib/serviceCatalog';
import { codePointLength, containsContactDetails, containsWebAddress } from '../../lib/textSecurity';
import { SlotPicker } from '../booking/SlotPicker';
import { buildSlotWeek, canGoBack, defaultDay, emptyWeekNotice } from '../booking/slotWeek';
import { Modal } from '../ui/Modal';
import { UiChips, UiSegmented } from '../ui/Surface';
import { FormError } from './FormError';
import { OfferField, OfferSection, OfferSwitch } from './OfferKit';
import { ServiceTermsFields, type ServiceTermField } from './ServiceTermsFields';
import { blankTermsDraft, readTermsDraft, setFree, termsDraftFromService, type ServiceTermsDraft } from './serviceDraft';

/**
 * The specialist's answer to a Panfilo.ai request: the terms of a session the member can accept
 * with one tap. The terms a service also has (length, turnaround, price) are the service editor's
 * own fields (ServiceTermsFields); on top of them, whether the price includes taxes, the format,
 * one to three of the page's free times (the booking picker, now holding several), whether the
 * member's acceptance books at once, how long the quote stands, and a short note.
 *
 * The same client mirror as the service editor says what is wrong before anything is sent; the
 * server still judges every term and its refusal lands on the field it names. Times are read from
 * the page's own schedule for this session length and are not held until the member accepts. The
 * same terms sent twice are one quote on the server, so the button only waits while a send is in
 * flight; sent unchanged from a composer opened on an adjustment, they are the answer "I keep my
 * proposal" — the composer says so (answersAdjustment), the server never guesses it from a retry. No
 * specialist text ever reaches the model: the note goes to the member alone.
 */

const MAX_TIMES = 3;
const NOTE_MAX = 300;
/** How far ahead a time may be offered: a quote stands a week at most, so a session months away serves no one. */
const WEEKS_AHEAD = 12;
const WEEK_MS = 7 * 86_400_000;
const DEFAULT_VALIDITY: PanfiloValidityHours = 72;
const VALIDITY_OPTIONS = PANFILO_VALIDITY_HOURS.map(String);
const VALIDITY_KEYS: Readonly<Record<PanfiloValidityHours, string>> = {
  24: 'panfiloQuoteValidity24h',
  72: 'panfiloQuoteValidity72h',
  168: 'panfiloQuoteValidity7d',
};
const NO_REFUSED: ReadonlySet<number> = new Set();

interface QuoteDraft extends ServiceTermsDraft {
  includesTaxes: boolean;
  mode: PanfiloQuoteMode;
  mayBook: boolean;
  validityHours: PanfiloValidityHours;
  /** The chosen instants, as the server spelled them, soonest first. */
  times: string[];
  note: string;
}

type QuoteField = ServiceTermField | 'includesTaxes' | 'mode' | 'mayBook' | 'validityHours' | 'times' | 'note';

/** The composer's field for each term the server may refuse. */
const TERM_FIELDS: Readonly<Record<keyof PanfiloQuoteTerms, QuoteField>> = {
  price: 'price',
  currency: 'currency',
  priceIncludesTaxes: 'includesTaxes',
  durationMinutes: 'sessionMinutes',
  mode: 'mode',
  proposedTimes: 'times',
  panfiloMayBook: 'mayBook',
  validityHours: 'validityHours',
  turnaroundValue: 'turnaroundValue',
  turnaroundUnit: 'turnaroundUnit',
  note: 'note',
};
/** The fields the mirror checks before a send. */
const CHECKED_FIELDS: readonly QuoteField[] = ['sessionMinutes', 'turnaroundValue', 'turnaroundUnit', 'price', 'currency', 'mode', 'note'];

/** A revision starts from the terms the member already saw; a first answer from the server's defaults. */
function openingDraft(item: PanfiloInboxItem): QuoteDraft {
  const quote = item.quote;
  if (quote) {
    return {
      ...termsDraftFromService({
        sessionMinutes: quote.durationMinutes,
        turnaroundValue: quote.turnaroundValue,
        turnaroundUnit: quote.turnaroundUnit,
        price: quote.price,
        currency: quote.currency,
      }),
      includesTaxes: quote.priceIncludesTaxes,
      mode: quote.mode,
      mayBook: quote.panfiloMayBook,
      validityHours: quote.validityHours,
      times: quote.proposedTimes,
      note: quote.note ?? '',
    };
  }
  return {
    ...blankTermsDraft(),
    includesTaxes: false,
    mode: item.modeWanted === 'video' ? 'video' : 'standard',
    mayBook: false,
    validityHours: DEFAULT_VALIDITY,
    times: [],
    note: '',
  };
}

/** The formats this quote may name: what the member asked for, within what the page can hold. */
function allowedModes(item: PanfiloInboxItem, videoAvailable: boolean): PanfiloQuoteMode[] {
  const modes: PanfiloQuoteMode[] = [];
  if (item.modeWanted !== 'video') modes.push('standard');
  if (item.modeWanted !== 'standard' && videoAvailable) modes.push('video');
  return modes;
}

export function QuoteComposer({ item, onClose }: { item: PanfiloInboxItem; onClose: () => void }) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';
  const locale = localeTag(language);
  const viewerZone = viewerTimeZone();
  const revised = item.quote !== null;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // The page's currencies, services (a base to copy from) and whether video is open to it.
  const myServices = useQuery<MyServices>({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: viewerId !== '',
  });
  const currencies = myServices.data?.currencies ?? [];
  const services = myServices.data?.services ?? [];
  const videoAvailable = myServices.data?.videoAvailable === true;
  const modes = allowedModes(item, videoAvailable);

  const [draft, setDraft] = useState<QuoteDraft>(() => openingDraft(item));
  // Opened on the member's adjustment or not, read once: a refetch while the specialist writes never
  // turns a plain send into the answer "I keep my proposal".
  const [answersAdjustment] = useState(() => item.status === 'adjustment_requested');
  const [baseId, setBaseId] = useState('');
  // A field says what is wrong with it once the specialist has been there; a revision's values are shown as they are.
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  const [refusal, setRefusal] = useState<{ key: string; field?: keyof PanfiloQuoteTerms } | null>(null);
  const [week, setWeek] = useState(() => weekRange(serverNow(), viewerZone));
  const [day, setDay] = useState<string | null>(null);

  const edit = (patch: Partial<QuoteDraft>) => {
    setRefusal(null);
    setVisited((current) => new Set([...current, ...Object.keys(patch)]));
    setDraft((current) => {
      // Another session length offers other free times: the ones chosen were free for the old one.
      const times = patch.sessionMinutes !== undefined && patch.sessionMinutes !== current.sessionMinutes ? [] : current.times;
      return { ...current, times, ...patch };
    });
  };
  const setPriceFree = (free: boolean) => {
    setRefusal(null);
    setVisited((current) => new Set([...current, 'price', 'currency']));
    setDraft((current) => setFree(current, free, currencies));
  };
  const applyService = (id: string) => {
    setBaseId(id);
    const service = services.find((candidate) => candidate.id === id);
    if (service) edit(termsDraftFromService(service));
  };
  const toggleTime = (instant: string) => {
    setRefusal(null);
    setVisited((current) => new Set([...current, 'times']));
    setDraft((current) => {
      const at = Date.parse(instant);
      const kept = current.times.filter((time) => Date.parse(time) !== at);
      if (kept.length < current.times.length) return { ...current, times: kept };
      if (current.times.length >= MAX_TIMES) return current;
      return { ...current, times: [...current.times, instant].sort((a, b) => Date.parse(a) - Date.parse(b)) };
    });
  };

  // The page's free times for this session length, one local week at a time.
  const minutes = draft.sessionMinutes;
  const slots = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.panfiloSlots(viewerId, minutes, week.fromIso),
    queryFn: () => fetchPanfiloSlots(minutes, week.fromIso, week.toIso),
    enabled: viewerId !== '',
  });
  const now = serverNow();
  const thisWeek = weekRange(now, viewerZone);
  const weekModel = buildSlotWeek({
    weekFromIso: week.fromIso,
    // A week that could not be read offers nothing, not the times an earlier read left behind.
    slots: slots.isError ? [] : slots.data?.slots ?? [],
    refused: NO_REFUSED,
    viewerZone,
    now,
  });
  const canForward = Date.parse(shiftWeek(week.fromIso, viewerZone, 1).fromIso) < Date.parse(thisWeek.fromIso) + WEEKS_AHEAD * WEEK_MS;

  const send = useMutation({
    mutationFn: (terms: PanfiloQuoteTerms) => sendPanfiloQuote(item.recipientId, terms, answersAdjustment),
    onMutate: () => setRefusal(null),
    onSuccess: (answer) => {
      void invalidateScheduling(queryClient, viewerId);
      // What the send did, in the server's words: in answer to an adjustment, the terms sent unchanged keep
      // the proposal ("kept"), or meet a round the clock already closed ("expired": the proposal stands,
      // nothing was sent). Otherwise a proposal went out.
      const round = answersAdjustment ? answer.adj?.answer : undefined;
      // A lapsed round is a warning, red like every failed action: the keep did not count.
      if (round === 'expired') addToast(t('panfiloAdjustLapsed'), 'warning');
      else addToast(t(round === 'kept' ? 'panfiloQuoteKept' : 'panfiloQuoteSent'), 'success');
      onClose();
    },
    onError: (error) => {
      const refused = panfiloQuoteRefusal(error);
      // The request moved under the open dialog (closed, lapsed, already answered): re-read, it leaves this
      // list and takes the dialog with it — so the reason goes where it outlives the card, and the dialog closes.
      if (panfiloStateMoved(error)) {
        addToast(t(refused.key), 'error');
        onClose();
        void invalidateScheduling(queryClient, viewerId);
        return;
      }
      setRefusal(refused);
    },
  });

  // The mirror of the server's rules: the service terms through the service editor's own validator,
  // the note through the one contact-details rule, the format against what the page can hold.
  const terms = readTermsDraft(draft, currencies);
  const termErrors = validateServiceInput({
    sessionMinutes: terms.sessionMinutes,
    turnaroundValue: terms.turnaroundValue,
    turnaroundUnit: terms.turnaroundUnit,
    ...(terms.price === null ? {} : { price: terms.price, currency: terms.currency }),
  }, currencies, 'update');
  const note = draft.note.trim();
  const noteInvalid = codePointLength(note) > NOTE_MAX || containsWebAddress(note) || containsContactDetails(note);
  const mode = modes.find((option) => option === draft.mode) ?? modes[0];
  const clientError = (field: QuoteField): string | undefined => {
    if (field === 'note') return noteInvalid ? 'panfiloQuoteNoteInvalid' : undefined;
    if (field === 'mode') return mode === undefined ? 'panfiloQuoteModeVideoClosed' : undefined;
    if (field === 'price') return terms.priceUnreadable ? SERVICE_FIELD_ERROR_KEYS.price : termErrors.price;
    if (field === 'currency' || field === 'turnaroundValue' || field === 'turnaroundUnit' || field === 'sessionMinutes') return termErrors[field];
    return undefined;
  };
  // The field's message: what the mirror found, else what the server refused about it.
  const messageFor = (field: QuoteField): string | null => {
    const reviewed = revised || field === 'mode' || visited.has(field) ? clientError(field) : undefined;
    const refused = refusal?.field !== undefined && TERM_FIELDS[refusal.field] === field ? refusal.key : undefined;
    const key = reviewed ?? refused;
    return key ? t(key) : null;
  };
  const blocked = send.isPending || !myServices.data || mode === undefined || terms.price === null
    || draft.times.length === 0 || CHECKED_FIELDS.some((field) => clientError(field) !== undefined);

  const submit = () => {
    if (blocked || mode === undefined || terms.price === null) return;
    send.mutate({
      price: terms.price,
      currency: terms.currency,
      priceIncludesTaxes: terms.price > 0 && draft.includesTaxes,
      durationMinutes: terms.sessionMinutes,
      mode,
      proposedTimes: draft.times,
      panfiloMayBook: draft.mayBook,
      validityHours: draft.validityHours,
      turnaroundValue: terms.turnaroundValue,
      turnaroundUnit: terms.turnaroundUnit,
      note: note === '' ? null : note,
    });
  };

  const validityOf = (value: string) => PANFILO_VALIDITY_HOURS.find((option) => String(option) === value);

  return (
    <Modal
      title={t('panfiloQuoteTitle')}
      onClose={onClose}
      footer={
        <div className="dash hubd-offer-foot">
          <button type="button" className="dash-btn" onClick={onClose} disabled={send.isPending}>{t('cancel')}</button>
          <button type="button" className="dash-btn dash-btn--ink" disabled={blocked} onClick={submit}>
            {t(revised ? 'panfiloQuoteSendRevised' : 'panfiloQuoteSend')}
          </button>
        </div>
      }
    >
      {myServices.isError ? (
        <div className="dash hubd-offer"><FormError message={t('hubLoadError')} /></div>
      ) : !myServices.data ? (
        <div className="dash hubd-offer" aria-busy="true">
          {[0, 1, 2].map((block) => <div key={block} className="dash-skeleton" style={{ height: 76 }} />)}
        </div>
      ) : (
        <div className="dash hubd-offer">
          {refusal && refusal.field === undefined && <FormError message={t(refusal.key)} />}

          {services.length > 0 && (
            <OfferSection>
              <OfferField label={t('panfiloQuoteBaseService')}>
                <select className="dash-input" value={baseId} onChange={(event) => applyService(event.target.value)}>
                  <option value="">{t('panfiloQuoteBaseNone')}</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>{service.title}</option>
                  ))}
                </select>
              </OfferField>
            </OfferSection>
          )}

          <ServiceTermsFields
            draft={draft}
            onEdit={edit}
            onFree={setPriceFree}
            currencies={currencies}
            messageFor={messageFor}
            locale={locale}
            priceExtra={(
              <>
                <OfferSwitch title={t('panfiloQuoteIncludesTaxes')} checked={draft.includesTaxes} onChange={(includesTaxes) => edit({ includesTaxes })} />
                <FormError message={messageFor('includesTaxes')} />
              </>
            )}
          />

          <OfferSection title={t('panfiloQuoteMode')}>
            {modes.length > 1 && mode !== undefined ? (
              <UiSegmented
                semantics="radiogroup"
                label={t('panfiloQuoteMode')}
                options={modes}
                value={mode}
                onChange={(next) => edit({ mode: next })}
                renderLabel={(value) => t(PANFILO_MODE_LABEL_KEYS[value])}
              />
            ) : mode !== undefined && (
              <p className="hubd-offer-switch-title">{t(PANFILO_MODE_LABEL_KEYS[mode])}</p>
            )}
            {mode !== undefined && item.modeWanted !== 'standard' && !videoAvailable && (
              <p className="hubd-offer-hint">{t('panfiloQuoteModeVideoClosed')}</p>
            )}
            <FormError message={messageFor('mode')} />
          </OfferSection>

          <OfferSection className="hubd-offer-slots">
            <SlotPicker
              titleRef={titleRef}
              title={t('panfiloQuoteTimes')}
              week={weekModel}
              weekFromIso={week.fromIso}
              day={defaultDay(weekModel, day)}
              onDay={setDay}
              selected={draft.times}
              onSelect={toggleTime}
              max={MAX_TIMES}
              touch
              viewerZone={viewerZone}
              businessZone={slots.data?.timeZone ?? null}
              locale={locale}
              now={now}
              canGoBack={canGoBack(week.fromIso, thisWeek.fromIso)}
              canGoForward={canForward}
              onWeek={(direction) => { setWeek(shiftWeek(week.fromIso, viewerZone, direction)); setDay(null); }}
              emptyNotice={slots.data ? emptyWeekNotice(weekModel, canForward, null) : null}
              horizonText={null}
              busy={slots.isFetching}
              failure={slots.isError ? t(panfiloErrorKey(slots.error)) : null}
              onRetry={() => { void slots.refetch(); }}
            />
            <p className="hubd-offer-hint">{t('panfiloQuoteTimesHint')}</p>
            {draft.times.length > 0 && (
              <UiChips
                label={t('panfiloQuoteTimes')}
                options={draft.times}
                selected={draft.times}
                renderLabel={(instant) => formatProposedTime(instant, viewerZone, locale)}
                onToggle={toggleTime}
              />
            )}
            {draft.times.length >= MAX_TIMES && <p className="hubd-offer-hint">{t('panfiloQuoteTimesMax')}</p>}
            <FormError message={messageFor('times')} />
          </OfferSection>

          <OfferSection>
            <OfferSwitch
              title={t('panfiloQuoteMayBook')}
              desc={t(draft.mayBook ? 'panfiloQuoteMayBookYesDesc' : 'panfiloQuoteMayBookNoDesc')}
              checked={draft.mayBook}
              onChange={(mayBook) => edit({ mayBook })}
            />
            <FormError message={messageFor('mayBook')} />
          </OfferSection>

          <OfferSection title={t('panfiloQuoteValidity')}>
            <UiSegmented
              semantics="radiogroup"
              label={t('panfiloQuoteValidity')}
              options={VALIDITY_OPTIONS}
              value={String(draft.validityHours)}
              onChange={(value) => {
                const validityHours = validityOf(value);
                if (validityHours) edit({ validityHours });
              }}
              renderLabel={(value) => {
                const hours = validityOf(value);
                return hours ? t(VALIDITY_KEYS[hours]) : value;
              }}
            />
            <p className="hubd-offer-hint">{t('panfiloQuoteValidityHint')}</p>
            <FormError message={messageFor('validityHours')} />
          </OfferSection>

          <OfferSection>
            <OfferField label={t('panfiloQuoteNote')}>
              <textarea
                className="dash-textarea"
                rows={3}
                maxLength={NOTE_MAX}
                aria-invalid={messageFor('note') ? true : undefined}
                value={draft.note}
                onChange={(event) => edit({ note: event.target.value })}
              />
            </OfferField>
            <p className="hubd-offer-hint">{t('panfiloQuoteNoteHint')}</p>
            <FormError message={messageFor('note')} />
          </OfferSection>
        </div>
      )}
    </Modal>
  );
}
