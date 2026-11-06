/**
 * The screens of the event pages, addressed by `?section=` as Settings addresses its own: the entry is a list
 * of rows, every row opens one screen, Back returns to the list, and any page can link straight to a screen.
 * A value the page does not know is ignored — the entry shows instead of a blank screen.
 */
import { parseSection } from '../hooks/useSectionScreen';

/** The management page of an event (/eventos/:id/gerir): edit it, or see who comes. */
export const EVENT_MANAGE_SCREENS = {
  edit: { labelKey: 'editEvent' },
  participants: { labelKey: 'participantsList' },
} as const;
export type EventManageScreen = keyof typeof EVENT_MANAGE_SCREENS;
const MANAGE_SECTIONS = ['edit', 'participants'] as const satisfies readonly EventManageScreen[];

export function eventManageScreen(section: string | null): EventManageScreen | null {
  return parseSection(section, MANAGE_SECTIONS);
}

/** The statuses a participant can be filtered by, as the participants screen lists them. */
export const PARTICIPANT_STATUS_FILTERS = ['all', 'inscrito', 'presente', 'cancelou', 'nao_compareceu'] as const;
export type ParticipantStatusFilter = (typeof PARTICIPANT_STATUS_FILTERS)[number];

export function participantStatusFilter(value: string | null): ParticipantStatusFilter {
  return PARTICIPANT_STATUS_FILTERS.find((status) => status === value) ?? 'all';
}

/** The creation of an event (/eventos/criar): one screen for each part of the form. */
export const CREATE_EVENT_SCREENS = {
  info: { labelKey: 'eventGeneralInfo' },
  location: { labelKey: 'eventLocationStep' },
  date: { labelKey: 'eventDateStep' },
  participants: { labelKey: 'eventParticipantsStep' },
} as const;
export type CreateEventScreen = keyof typeof CREATE_EVENT_SCREENS;
const CREATE_SECTIONS = ['info', 'location', 'date', 'participants'] as const satisfies readonly CreateEventScreen[];

export function createEventScreen(section: string | null): CreateEventScreen | null {
  return parseSection(section, CREATE_SECTIONS);
}
