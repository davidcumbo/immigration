import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useBooking } from '../lib/BookingContext';
import { useLanguage } from '../lib/LanguageContext';
import { localeTag } from '../lib/i18n/language';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { openMessages } from '../lib/desktopMessages';
import {
  bookingErrorMessageKey,
  createBooking,
  fetchBookingById,
  fetchBookingMenu,
  fetchSlots,
  invalidateScheduling,
  type BookingItem,
  type BookingMenu,
  type BookingMode,
} from '../lib/bookings';
import { captureTransferEvidence } from '../lib/transferEvidenceClient';
import { requestManualBookingPayment, holdBookingForPayment } from '../lib/serviceBookingPayments';
import {
  addMinutesToInstant,
  formatBookingWhen,
  formatLocalDay,
  localDayOf,
  shiftWeek,
  viewerTimeZone,
  weekRange,
} from '../lib/bookingTime';
import { toBookingCalendarEvent } from '../lib/calendar';
import { formatPrice } from '../lib/creditsClient';
import { serverNow } from '../lib/mentoring';
import type { ServicePublic } from '../lib/serviceCatalog';
import { rpcRefusal } from '../lib/rpcFallback';
import { Modal } from './ui/Modal';
import { LoginRequiredModal } from './LoginRequiredModal';
import { PaymentMethodSheet } from './payments/PaymentMethodSheet';
import { DoneStep } from './booking/DoneStep';
import { ModeStep } from './booking/ModeStep';
import { ReviewStep } from './booking/ReviewStep';
import { ServiceStep } from './booking/ServiceStep';
import { SlotPicker } from './booking/SlotPicker';
import { asksModality, modalityOf, nextStep, openingStep, previousStep, type BookingStep } from './booking/bookingSteps';
import { buildSlotWeek, canGoBack, canShowWeek, defaultDay, emptyWeekNotice, slotsWindowEnd } from './booking/slotWeek';
import { siteOrigin } from '../lib/platform';

/**
 * The booking flow, in one dialog: the service, the modality when it is a choice, the day and the
 * time, a review, and the answer. The server decides every rule (what can be booked, when, and in
 * which mode); this screen offers what the server offers and says what it refused.
 */
export function BookingModal() {
  const { isOpen, businessId, serviceId, closeBooking } = useBooking();
  const { user } = useAuth();
  if (!isOpen || !businessId) return null;
  // Signed out, the login prompt comes before any step: a booking is always made by a person.
  if (!user) return <LoginRequiredModal isOpen onClose={closeBooking} />;
  // The account is part of the key: when another tab signs in as someone else, the flow starts over
  // instead of carrying a typed note or a confirmation into the new account.
  return (
    <BookingFlow
      key={`${user.id}:${businessId}:${serviceId ?? ''}`}
      businessId={businessId}
      serviceId={serviceId}
      viewerId={user.id}
      onClose={closeBooking}
    />
  );
}

interface FlowProps {
  businessId: string;
  /** A service chosen before the dialog opened (its card, or a deep link). */
  serviceId: string | null;
  viewerId: string;
  onClose: () => void;
}

function BookingFlow({ businessId, serviceId, viewerId, onClose }: FlowProps) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const locale = localeTag(language);
  const viewerZone = viewerTimeZone();
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  const menuQuery = useQuery({
    queryKey: queryKeys.bookings.menu(viewerId, businessId),
    queryFn: () => fetchBookingMenu(businessId),
    ...sensitiveQueryOptions(),
  });
  const menu = menuQuery.data;
  const ownerId = menu?.business.ownerId ?? null;
  const bookable = menu?.services.filter((candidate) => candidate.bookable === true) ?? [];
  const preselected = serviceId ? bookable.find((candidate) => candidate.id === serviceId) ?? null : null;

  const [chosenId, setChosenId] = useState<string | null>(null);
  const [stepChoice, setStepChoice] = useState<BookingStep | null>(null);
  const [mode, setMode] = useState<BookingMode>('standard');
  const [week, setWeek] = useState(() => weekRange(serverNow(), viewerZone));
  const [day, setDay] = useState<string | null>(null);
  const [instant, setInstant] = useState<string | null>(null);
  // Instants the server refused in this dialog, by epoch: never offered again here (A43).
  const [refused, setRefused] = useState<ReadonlySet<number>>(() => new Set());
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<BookingItem | null>(null);
  const [payBooking, setPayBooking] = useState<BookingItem | null>(null);

  const service: ServicePublic | null = bookable.find((candidate) => candidate.id === (chosenId ?? preselected?.id)) ?? null;
  const step: BookingStep = result ? 'done' : (stepChoice ?? openingStep(preselected));
  const back = service ? previousStep(step, service, preselected !== null) : null;

  const slotServiceId = service?.id ?? '';
  const slotsKey = queryKeys.bookings.slots(viewerId, slotServiceId, week.fromIso);
  const slotsQuery = useQuery({
    queryKey: slotsKey,
    queryFn: () => fetchSlots(slotServiceId, week.fromIso, slotsWindowEnd(week.toIso, serverNow())),
    enabled: slotServiceId !== '' && (step === 'slot' || step === 'review'),
    ...sensitiveQueryOptions(),
  });
  const slotWindow = slotsQuery.data;
  const businessZone = slotWindow?.timeZone ?? menu?.business.timeZone ?? null;
  const now = serverNow();
  // A week that could not be read offers nothing, not the times an earlier read left behind; its
  // strip still stands, so the customer can change week or ask again.
  const offered = slotsQuery.isError ? [] : slotWindow?.slots;
  const model = offered
    ? buildSlotWeek({ weekFromIso: week.fromIso, slots: offered, refused, viewerZone, now })
    : null;
  const nextAllowed = canShowWeek(shiftWeek(week.fromIso, viewerZone, 1).fromIso, slotWindow?.horizonEndsAt ?? null, now);
  const horizonDay = slotWindow?.horizonEndsAt ? localDayOf(slotWindow.horizonEndsAt, viewerZone) : null;

  // Focus follows the step, so a screen reader announces the step the customer moved to.
  useEffect(() => {
    titleRef.current?.focus();
  }, [step]);

  // Set and read synchronously: TanStack's isPending reaches React a render late, and a second
  // click inside that gap would send a second request.
  const creating = useRef(false);
  const finishBooked = async (item: BookingItem) => {
    setNotice(null);
    setPayBooking(null);
    setResult(item);
    await invalidateScheduling(queryClient, viewerId);
  };
  const onSlotConflict = (error: unknown, startsAt: string) => {
    setNotice(t(bookingErrorMessageKey(error)));
    const hint = rpcRefusal(error)?.hint;
    if (hint === 'booking_slot_taken' || hint === 'booking_slot_invalid') {
      setRefused((current) => new Set(current).add(Date.parse(startsAt)));
      setInstant(null);
      setStepChoice('slot');
      void queryClient.invalidateQueries({ queryKey: slotsKey });
    }
  };
  const create = useMutation({
    mutationFn: createBooking,
    onSettled: () => {
      creating.current = false;
    },
    onSuccess: (item) => { void finishBooked(item); },
    onError: (error, variables) => onSlotConflict(error, variables.startsAt),
  });
  const holdPay = useMutation({
    mutationFn: holdBookingForPayment,
    onSettled: () => {
      creating.current = false;
    },
    onSuccess: (item) => {
      setNotice(null);
      if (item.status === 'pending_payment' && (item.price ?? 0) > 0) {
        setPayBooking(item);
        return;
      }
      void finishBooked(item);
    },
    onError: (error, variables) => onSlotConflict(error, variables.startsAt),
  });

  const chooseService = (picked: ServicePublic) => {
    setChosenId(picked.id);
    setStepChoice(nextStep('service', picked));
    setDay(null);
    setInstant(null);
    setNotice(null);
  };

  const goTo = (next: BookingStep) => {
    setStepChoice(next);
    setNotice(null);
  };

  const moveWeek = (direction: -1 | 1) => {
    setWeek(shiftWeek(week.fromIso, viewerZone, direction));
    setDay(null);
    setInstant(null);
  };

  const messageOwner = ownerId
    ? () => {
      openMessages(navigate, `/messages?type=user&id=${encodeURIComponent(ownerId)}`);
      onClose();
    }
    : undefined;

  const confirm = () => {
    if (!service || !instant || creating.current) return;
    creating.current = true;
    const payload = {
      serviceId: service.id,
      startsAt: instant,
      mode: modalityOf(service, mode),
      note: note.trim() || undefined,
      customerTimeZone: viewerZone,
    };
    if ((service.price ?? 0) > 0) {
      holdPay.mutate(payload);
      return;
    }
    create.mutate({
      serviceId: service.id,
      startsAt: instant,
      mode: modalityOf(service, mode),
      note: note.trim() || null,
    });
  };

  const payBusy = create.isPending || holdPay.isPending;

  const footer = step === 'done' ? (
    <button type="button" onClick={onClose} className="ui-pill ui-pill--keep-label">{t('close')}</button>
  ) : (
    <>
      {back && <button type="button" onClick={() => goTo(back)} className="ui-pill ui-pill--keep-label">{t('bookingBack')}</button>}
      {step === 'mode' && (
        <button type="button" onClick={() => goTo('slot')} className="ui-pill ui-pill--primary ui-pill--keep-label">{t('bookingContinue')}</button>
      )}
      {step === 'slot' && (
        <button
          type="button"
          onClick={() => goTo('review')}
          disabled={!instant}
          className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-40"
        >
          {t('bookingContinue')}
        </button>
      )}
      {step === 'review' && (
        <button
          type="button"
          onClick={confirm}
          disabled={payBusy || !instant}
          className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-40"
        >
          {t('bookingConfirmAction')}
        </button>
      )}
    </>
  );

  const renderBody = (): React.ReactNode => {
    if (menuQuery.isPending) return <p className="ui-row-desc">{t('loading')}</p>;
    if (menuQuery.isError) return <p role="alert" className="text-error text-sm">{t(bookingErrorMessageKey(menuQuery.error))}</p>;
    if (!menu) return null;
    if (!menu.bookable) return <NotBookable reason={menu.reason} onMessage={messageOwner} onClose={onClose} />;
    if (bookable.length === 0) return <p className="text-sm">{t('bookingNoBookableServices')}</p>;
    if (step === 'service') {
      return (
        <ServiceStep
          titleRef={titleRef}
          services={bookable}
          selectedId={service?.id ?? null}
          videoOpen={menu.videoAvailable}
          onSelect={chooseService}
        />
      );
    }
    if (!service) return null;
    if (step === 'mode' && asksModality(service)) {
      return <ModeStep titleRef={titleRef} value={mode} onChange={setMode} />;
    }
    if (step === 'slot') {
      if (!model) return <p className="ui-row-desc">{t('loading')}</p>;
      return (
        <SlotPicker
          titleRef={titleRef}
          week={model}
          weekFromIso={week.fromIso}
          day={defaultDay(model, day)}
          onDay={(picked) => { setDay(picked); setInstant(null); }}
          selected={instant ? [instant] : []}
          onSelect={setInstant}
          viewerZone={viewerZone}
          businessZone={businessZone}
          locale={locale}
          now={now}
          canGoBack={canGoBack(week.fromIso, weekRange(now, viewerZone).fromIso)}
          canGoForward={nextAllowed}
          onWeek={moveWeek}
          emptyNotice={emptyWeekNotice(model, nextAllowed, slotWindow?.reason ?? null)}
          horizonText={horizonDay ? formatLocalDay(horizonDay, locale, { day: 'numeric', month: 'long', year: 'numeric' }) : null}
          onMessage={messageOwner}
          busy={slotsQuery.isFetching}
          failure={slotsQuery.isError ? t(bookingErrorMessageKey(slotsQuery.error)) : null}
          onRetry={() => { void slotsQuery.refetch(); }}
        />
      );
    }
    if (step === 'review' && instant && businessZone) {
      const when = formatBookingWhen(
        { startsAt: instant, endsAt: addMinutesToInstant(instant, service.sessionMinutes), timeZone: businessZone },
        'customer',
        viewerZone,
        locale,
        t,
      );
      return (
        <ReviewStep
          titleRef={titleRef}
          service={service}
          mode={modalityOf(service, mode)}
          when={when}
          customerZone={viewerZone}
          note={note}
          onNote={setNote}
        />
      );
    }
    if (step === 'done' && result) {
      const when = formatBookingWhen(result, 'customer', viewerZone, locale, t);
      const calendarEvent = result.can.calendar ? toBookingCalendarEvent(result, { origin: siteOrigin(), t }) : null;
      return <DoneStep titleRef={titleRef} item={result} when={when} calendarEvent={calendarEvent} onDone={onClose} />;
    }
    return null;
  };

  const paySheet = payBooking && (payBooking.price ?? 0) > 0 ? (
    <PaymentMethodSheet
      purpose="service_booking"
      itemId={payBooking.id}
      itemLabel={payBooking.service?.title || service?.title || t('bookConsultation')}
      priceLabel={formatPrice(Math.round((payBooking.price ?? 0) * 100), (payBooking.currency || 'usd').toLowerCase())}
      currency={(payBooking.currency || 'usd').toLowerCase()}
      userId={viewerId}
      onChooseManual={async () => {
        // Same path as credit packs: capture location + selfie (HS) before minting the reference.
        await captureTransferEvidence('HS');
        await requestManualBookingPayment({ bookingId: payBooking.id, method: 'bank' });
        await finishBooked({ ...payBooking, status: 'pending_approval' });
      }}
      onChooseCrypto={async () => {
        await requestManualBookingPayment({ bookingId: payBooking.id, method: 'crypto' });
        await finishBooked({ ...payBooking, status: 'pending_approval' });
      }}
      onCardPaid={() => {
        // PaymentElementModal only reaches here after confirmCardCheckout completed/settled
        // (HandyPay confirmed). Re-read the booking — never invent "approved" on the client.
        void (async () => {
          const fromServer = await fetchBookingById(payBooking.id);
          if (fromServer?.status === 'approved') {
            await finishBooked(fromServer);
            return;
          }
          // Still pending_payment / processing: show sent, not confirmed.
          await finishBooked(fromServer ?? { ...payBooking, status: 'pending_payment' });
        })();
      }}
      onClose={() => setPayBooking(null)}
    />
  ) : null;

  return (
    <>
      <Modal title={t('bookConsultation')} onClose={onClose} footer={footer}>
        <div aria-live="polite">
          {notice && <p role="alert" className="text-error mb-4 text-sm">{notice}</p>}
        </div>
        {renderBody()}
      </Modal>
      {paySheet}
    </>
  );
}

/** The menu's answer when nothing can be booked here, with the one action its reason allows. */
function NotBookable({ reason, onMessage, onClose }: {
  reason: BookingMenu['reason'];
  onMessage?: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  if (reason === 'own_service') {
    return (
      <div className="space-y-4 text-sm">
        <p>{t('bookingOwnPage')}</p>
        <Link to="/dashboard?section=services" onClick={onClose} className="ui-pill ui-pill--keep-label">
          {t('serviceManageInPanel')}
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm">
      <p>{t(reason === 'no_schedule' ? 'bookingNoSchedule' : 'bookingUnavailableLine')}</p>
      {onMessage && (
        <button type="button" onClick={onMessage} className="ui-pill ui-pill--primary ui-pill--keep-label">
          {t('serviceMessage')}
        </button>
      )}
    </div>
  );
}
