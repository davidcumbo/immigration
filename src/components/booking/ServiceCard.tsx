import React from 'react';
import { Link } from 'react-router-dom';
import { Video } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { fillCopy } from '../../lib/bookingTime';
import {
  CONFIRMATION_LABEL_KEYS,
  formatServicePrice,
  formatSession,
  formatTurnaround,
  serviceStatusKey,
  type ServiceOwner,
  type ServicePublic,
} from '../../lib/serviceCatalog';
import { cn } from '../../lib/utils';

/**
 * One service, in the three places a service is shown: the public list (a customer books it), the
 * owner's list (the specialist edits it) and the booking flow (the customer picks it). The facts
 * and badges are the same everywhere; only the action differs.
 *
 * `videoOpen` says whether the face-to-face mode is offered right now. Only the sources that know
 * (booking_menu, service_list_mine) can say so; a directory row cannot, so its card never shows the
 * badge (A3, E27).
 */
interface CardBase {
  videoOpen: boolean;
  /**
   * Drawn inside a dialog whose title is already the service's (the profile's service list opens
   * one): no card of its own, no title line, and the whole description instead of three lines.
   */
  plain?: boolean;
}

/** "30 min · Grátis · 3 dias": the line every list and card of services shows under the title. */
export function serviceFacts(service: ServicePublic | ServiceOwner, t: (key: string) => string, locale: string): string {
  return [
    formatSession(service.sessionMinutes, locale),
    formatServicePrice(service.price, service.currency, locale, t('serviceFree')),
    formatTurnaround(service.turnaroundValue, service.turnaroundUnit, t),
  ].filter(Boolean).join(' · ');
}

export type ServiceCardProps =
  | (CardBase & {
      variant: 'public';
      service: ServicePublic;
      /** Opens the booking flow. Omitted where the card only informs. */
      onBook?: () => void;
      /** Writes to the specialist, for a service that is not bookable right now. */
      onMessage?: () => void;
      /** The reason the service cannot be booked, when the menu says so. */
      notice?: string | null;
    })
  | (CardBase & {
      variant: 'select';
      service: ServicePublic;
      selected: boolean;
      onSelect: () => void;
    })
  | (CardBase & {
      variant: 'owner';
      service: ServiceOwner;
      busy?: boolean;
      onEdit?: () => void;
      onTogglePause?: () => void;
      onRemove?: () => void;
      /** Shown for a refused service: sends it back to review with the edits made. */
      onResubmit?: () => void;
      /** Where the specialist manages the services in the Hub. */
      manageTo?: string;
    });

export function ServiceCard(props: ServiceCardProps) {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const { service } = props;
  const facts = serviceFacts(service, t, locale);
  const plain = props.plain === true;
  const shell = plain ? 'flex flex-col gap-3' : 'ui-card ui-card--padded flex flex-col gap-3';

  const badges = (
    <>
      <span className="ui-chip">{t(CONFIRMATION_LABEL_KEYS[service.confirmation])}</span>
      {props.videoOpen && service.videoMode !== 'off' && (
        <span className="ui-chip ui-chip--accent">
          <Video size={13} aria-hidden="true" />
          {t(service.videoMode === 'only' ? 'serviceFaceOnly' : 'serviceFaceOptional')}
        </span>
      )}
    </>
  );

  const header = (
    <div className="min-w-0">
      {!plain && <p className="ui-row-title">{service.title}</p>}
      <p className="ui-row-desc">{facts}</p>
    </div>
  );

  // What the customer reads before booking. Plain text, as typed (React escapes it; line breaks kept),
  // clamped to a few lines. The owner's card stays compact: the editor shows the whole text.
  const description = service.description.trim() !== '' && (
    <p className={cn('ui-row-desc whitespace-pre-line break-words', !plain && 'line-clamp-3')}>{service.description}</p>
  );

  if (props.variant === 'select') {
    return (
      <button
        type="button"
        aria-pressed={props.selected}
        onClick={props.onSelect}
        className={cn('ui-card ui-card--padded flex w-full flex-col gap-3 text-left', props.selected && 'border-accent')}
      >
        {header}
        {description}
        <div className="flex flex-wrap gap-2">{badges}</div>
      </button>
    );
  }

  if (props.variant === 'public') {
    const canBook = service.bookable !== false;
    return (
      <article className={shell}>
        {header}
        {description}
        {service.includes.length > 0 && (
          <div>
            <p className="ui-field-label ui-field-label--inline">{t('serviceIncludes')}</p>
            <ul className="ui-row-desc list-disc pl-5">
              {service.includes.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        )}
        {service.excludes.length > 0 && (
          <div>
            <p className="ui-field-label ui-field-label--inline">{t('serviceExcludes')}</p>
            <ul className="ui-row-desc list-disc pl-5">
              {service.excludes.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">{badges}</div>
        {props.notice && <p className="ui-row-desc">{props.notice}</p>}
        <div className="flex flex-wrap gap-2">
          {canBook && props.onBook && (
            <button
              type="button"
              onClick={props.onBook}
              aria-label={`${t('bookNow')}: ${service.title}`}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              {t('bookNow')}
            </button>
          )}
          {!canBook && props.onMessage && (
            <button type="button" onClick={props.onMessage} className="ui-pill ui-pill--keep-label">
              {t('serviceMessage')}
            </button>
          )}
        </div>
      </article>
    );
  }

  const owned = props.service;
  const upcoming = fillCopy(
    t(owned.upcomingCount === 1 ? 'bookingUpcomingCountOne' : 'bookingUpcomingCountMany'),
    { count: String(owned.upcomingCount) },
  );
  return (
    <article className={shell}>
      {header}
      {plain && description}
      <div className="flex flex-wrap items-center gap-2">
        <span className="ui-chip">{t(serviceStatusKey(owned))}</span>
        {badges}
        <span className="ui-row-desc">{upcoming}</span>
      </div>
      {owned.status === 'rejected' && owned.adminMessage && (
        <p className="text-error text-sm">{owned.adminMessage}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {props.onEdit && (
          <button type="button" onClick={props.onEdit} disabled={props.busy} className="ui-pill ui-pill--keep-label">
            {t('serviceEdit')}
          </button>
        )}
        {props.onResubmit && (
          <button type="button" onClick={props.onResubmit} disabled={props.busy} className="ui-pill ui-pill--primary ui-pill--keep-label">
            {t('serviceResubmit')}
          </button>
        )}
        {props.onTogglePause && (
          <button type="button" onClick={props.onTogglePause} disabled={props.busy} className="ui-pill ui-pill--keep-label">
            {t(owned.paused ? 'serviceResume' : 'servicePause')}
          </button>
        )}
        {props.onRemove && (
          <button type="button" onClick={props.onRemove} disabled={props.busy} className="ui-pill ui-pill--keep-label">
            {t('serviceRemove')}
          </button>
        )}
        {props.manageTo && (
          <Link to={props.manageTo} className="ui-pill ui-pill--keep-label">
            {t('serviceManageInPanel')}
          </Link>
        )}
      </div>
    </article>
  );
}
