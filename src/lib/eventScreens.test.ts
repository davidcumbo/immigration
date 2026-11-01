import { describe, expect, it } from 'vitest';
import {
  CREATE_EVENT_SCREENS, EVENT_MANAGE_SCREENS, createEventScreen, eventManageScreen, participantStatusFilter,
} from './eventScreens';

describe('the screens of the event management page, addressed by ?section=', () => {
  it('knows each screen by its name', () => {
    expect(eventManageScreen('edit')).toBe('edit');
    expect(eventManageScreen('participants')).toBe('participants');
  });

  it('shows the entry for no section, an unknown one, or a name that only an object inherits', () => {
    expect(eventManageScreen(null)).toBeNull();
    expect(eventManageScreen('')).toBeNull();
    expect(eventManageScreen('settings')).toBeNull();
    expect(eventManageScreen('constructor')).toBeNull();
    expect(eventManageScreen('__proto__')).toBeNull();
  });

  it('names every screen with a key the bar can translate', () => {
    expect(Object.values(EVENT_MANAGE_SCREENS).map((screen) => screen.labelKey)).toEqual(['editEvent', 'participantsList']);
  });
});

describe('the status a participants list is filtered by', () => {
  it('keeps the four statuses and falls back to everyone for anything else', () => {
    for (const status of ['inscrito', 'presente', 'cancelou', 'nao_compareceu']) expect(participantStatusFilter(status)).toBe(status);
    expect(participantStatusFilter('all')).toBe('all');
    expect(participantStatusFilter(null)).toBe('all');
    expect(participantStatusFilter('hacked')).toBe('all');
  });
});

describe('the screens of the event creation page', () => {
  it('has one screen for each part of the form, in the order the form is filled', () => {
    expect(Object.keys(CREATE_EVENT_SCREENS)).toEqual(['info', 'location', 'date', 'participants']);
    for (const screen of Object.keys(CREATE_EVENT_SCREENS)) expect(createEventScreen(screen)).toBe(screen);
  });

  it('ignores what it does not know', () => {
    expect(createEventScreen(null)).toBeNull();
    expect(createEventScreen('toString')).toBeNull();
    expect(createEventScreen('step=2')).toBeNull();
  });
});
