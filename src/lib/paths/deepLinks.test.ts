/**
 * Contextual actions — that they are safe, and that they are honest.
 *
 * "Honest" is the load-bearing word: a link may only carry a filter parameter when the
 * destination page genuinely filters on it. A `?country=` on a page that ignores query
 * strings would look like a working filter and silently be decoration.
 */

import { describe, it, expect } from 'vitest';
import { accommodationsLink, jobsLink, pathActions } from './deepLinks';
import { PATH_TYPES } from './types';

describe('deep link construction', () => {
  it('carries the destination into the jobs page filter', () => {
    expect(jobsLink({ country: 'Portugal' })).toBe('/jobs?location=Portugal');
  });

  it('prefers the city, which is the more useful filter', () => {
    expect(jobsLink({ country: 'Portugal', city: 'Porto' })).toBe('/jobs?location=Porto');
  });

  it('falls back to the plain route when there is no destination context', () => {
    expect(jobsLink({})).toBe('/jobs');
    expect(accommodationsLink({ country: null, city: null })).toBe('/accommodations');
    expect(jobsLink({ country: '   ' })).toBe('/jobs');
  });

  it('encodes values rather than concatenating them into the URL', () => {
    // Country and city names really do contain spaces and accents, and a hand-built
    // query string is how an injected parameter gets in.
    expect(jobsLink({ country: 'Estados Unidos' })).toBe('/jobs?location=Estados+Unidos');
    expect(accommodationsLink({ city: 'São Paulo' })).toContain('S%C3%A3o+Paulo');
    const hostile = jobsLink({ city: 'a&b=c#d' });
    expect(hostile.startsWith('/jobs?location=')).toBe(true);
    // Exactly one parameter survives: nothing was smuggled in as a second one.
    expect(new URL(hostile, 'https://example.test').searchParams.get('location')).toBe('a&b=c#d');
  });

  it('uses the parameter name each target page actually reads', () => {
    // JobsPage seeds locationTerm from ?location=; AccommodationsPage seeds its search
    // box from ?q=. These names are a contract with those two pages.
    expect(jobsLink({ country: 'Irlanda' })).toContain('location=');
    expect(accommodationsLink({ country: 'Irlanda' })).toContain('q=');
  });
});

describe('pathActions', () => {
  it('offers a route out of consumption for every objective in the taxonomy', () => {
    for (const type of PATH_TYPES) {
      const actions = pathActions(type, { country: 'Portugal' });
      expect(actions.length).toBeGreaterThan(0);
      for (const action of actions) {
        expect(action.href.startsWith('/')).toBe(true);
        expect(action.labelKey).toBeTruthy();
        expect(action.signalType).toBeTruthy();
      }
    }
  });

  it('leads an employment objective to jobs first', () => {
    const actions = pathActions('work_in_country', { country: 'Portugal' });
    expect(actions[0].key).toBe('jobs');
    expect(actions[0].href).toBe('/jobs?location=Portugal');
  });

  it('leads a documents objective to a specialist, not to jobs', () => {
    const keys = pathActions('prepare_documents', { country: 'Portugal' }).map((a) => a.key);
    expect(keys[0]).toBe('specialists');
    expect(keys).not.toContain('jobs');
  });

  it('leads an integration objective to communities and events', () => {
    const keys = pathActions('integrate_locally', { country: 'Portugal' }).map((a) => a.key);
    expect(keys).toContain('communities');
    expect(keys).toContain('events');
  });

  it('only puts a filter on the two routes that can honour one', () => {
    // Everything else links to the plain route. When those pages learn to read the URL,
    // this expectation is what should change first.
    const filtered = PATH_TYPES.flatMap((type) => pathActions(type, { country: 'Portugal' }))
      .filter((action) => action.href.includes('?'))
      .map((action) => action.key);
    expect(new Set(filtered)).toEqual(new Set(['jobs', 'accommodation']));
  });

  it('never emits a duplicate action within one Path', () => {
    for (const type of PATH_TYPES) {
      const keys = pathActions(type, {}).map((a) => a.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
