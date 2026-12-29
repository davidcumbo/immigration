import { describe, expect, it } from 'vitest';
import type { ServicePublic } from '../../lib/serviceCatalog';
import { asksModality, modalityOf, nextStep, openingStep, previousStep } from './bookingSteps';

function service(videoMode: ServicePublic['videoMode']): ServicePublic {
  return {
    id: 'svc-1',
    title: 'Consulta',
    description: '',
    includes: [],
    requirements: [],
    excludes: [],
    sessionMinutes: 60,
    turnaroundValue: null,
    turnaroundUnit: null,
    price: 0,
    currency: null,
    confirmation: 'manual',
    videoMode,
    status: 'active',
    paused: false,
    bookable: true,
  };
}

describe('asksModality and modalityOf', () => {
  it('asks only an optional service, and fixes the modality of the other two', () => {
    expect(asksModality(service('optional'))).toBe(true);
    expect(asksModality(service('only'))).toBe(false);
    expect(asksModality(service('off'))).toBe(false);
    expect(modalityOf(service('only'), 'standard')).toBe('video');
    expect(modalityOf(service('off'), 'video')).toBe('standard');
    expect(modalityOf(service('optional'), 'video')).toBe('video');
  });
});

describe('the order of the steps', () => {
  it('opens on the service step, or after it when the service is already chosen', () => {
    expect(openingStep(null)).toBe('service');
    expect(openingStep(service('optional'))).toBe('mode');
    expect(openingStep(service('off'))).toBe('slot');
  });

  it('runs service, mode, slot, review, done, and skips the mode step where it does not apply', () => {
    expect(nextStep('service', service('optional'))).toBe('mode');
    expect(nextStep('service', service('off'))).toBe('slot');
    expect(nextStep('mode', service('optional'))).toBe('slot');
    expect(nextStep('slot', service('off'))).toBe('review');
    expect(nextStep('review', service('off'))).toBe('done');
  });

  it('goes back to the mode step where there is one, and to the service step only when it was not skipped', () => {
    expect(previousStep('slot', service('optional'), true)).toBe('mode');
    expect(previousStep('slot', service('off'), false)).toBe('service');
    expect(previousStep('slot', service('off'), true)).toBeNull();
    expect(previousStep('mode', service('optional'), false)).toBe('service');
    expect(previousStep('mode', service('optional'), true)).toBeNull();
    expect(previousStep('review', service('off'), false)).toBe('slot');
    expect(previousStep('done', service('off'), false)).toBeNull();
  });
});
