import { describe, expect, it } from 'vitest';
import { isFeedPagePayload, withoutTurismoJourneys } from './feed';
import { withoutProfileJourneys } from './profileView';

describe('withoutTurismoJourneys', () => {
  const page = {
    posts: [{ id: 'p-1' }],
    turismo: [],
    events: [],
    help: [],
  };

  it('accepts a page without a journeys key and keeps the same object', () => {
    expect(isFeedPagePayload(page)).toBe(true);
    expect(withoutTurismoJourneys(page)).toBe(page);
  });

  it('drops a legacy journeys key', () => {
    const legacy = { ...page, journeys: [{ id: 'j-1' }] };
    const stripped = withoutTurismoJourneys(legacy);
    expect(stripped).toEqual(page);
    expect(stripped).not.toHaveProperty('journeys');
  });

  it('refuses a payload missing a core list', () => {
    expect(withoutTurismoJourneys({ posts: [], turismo: [], help: [] })).toBeNull();
  });
});

describe('withoutProfileJourneys', () => {
  const view = {
    profile: { id: 'u-1' },
    posts: [],
    reposts: [],
    businessProfile: null,
  };

  it('accepts a view without journeys and keeps the same object', () => {
    expect(withoutProfileJourneys(view)).toBe(view);
  });

  it('drops a legacy journeys key', () => {
    const legacy = { ...view, journeys: [{ id: 'j-1' }] };
    const stripped = withoutProfileJourneys(legacy);
    expect(stripped).toEqual(view);
    expect(stripped).not.toHaveProperty('journeys');
  });
});