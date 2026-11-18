import { describe, expect, it } from 'vitest';
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
  companionsStillNeeded,
  hasCompanionsForServiceCreate,
  hasCompanionsForSpecialist,
  profileSharePath,
} from './specialistCompanions';

describe('specialist companion thresholds', () => {
  it('requires 15 companions to become a specialist', () => {
    expect(SPECIALIST_MIN_COMPANIONS).toBe(15);
    expect(hasCompanionsForSpecialist(14)).toBe(false);
    expect(hasCompanionsForSpecialist(15)).toBe(true);
    expect(hasCompanionsForSpecialist(null)).toBe(false);
    expect(hasCompanionsForSpecialist(undefined)).toBe(false);
  });

  it('requires 100 companions to create a service', () => {
    expect(SERVICE_CREATE_MIN_COMPANIONS).toBe(100);
    expect(hasCompanionsForServiceCreate(99)).toBe(false);
    expect(hasCompanionsForServiceCreate(100)).toBe(true);
  });

  it('counts how many companions are still needed', () => {
    expect(companionsStillNeeded(3, 15)).toBe(12);
    expect(companionsStillNeeded(15, 15)).toBe(0);
    expect(companionsStillNeeded(null, 15)).toBe(15);
  });

  it('builds the profile share path', () => {
    expect(profileSharePath('11111111-2222-4333-8444-555555555555'))
      .toBe('/profile/11111111-2222-4333-8444-555555555555');
  });
});
