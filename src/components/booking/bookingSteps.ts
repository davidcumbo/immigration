/**
 * The booking flow's order, as pure rules: which steps a service needs and where Back and Continue
 * lead. A service chosen before the modal opened skips the service step. Only an optional
 * face-to-face service asks for the modality; a video-only service is video and a service without
 * video is standard, so neither shows the step.
 */
import type { BookingMode } from '../../lib/bookings';
import type { ServicePublic } from '../../lib/serviceCatalog';

export type BookingStep = 'service' | 'mode' | 'slot' | 'review' | 'done';

export function asksModality(service: Pick<ServicePublic, 'videoMode'>): boolean {
  return service.videoMode === 'optional';
}

/** The modality a booking is made in: fixed by a video-only or a video-less service, chosen otherwise. */
export function modalityOf(service: Pick<ServicePublic, 'videoMode'>, chosen: BookingMode): BookingMode {
  if (service.videoMode === 'only') return 'video';
  if (service.videoMode === 'off') return 'standard';
  return chosen;
}

/** Where the flow opens: the service step, or the first step after it when the service is already known. */
export function openingStep(service: ServicePublic | null): BookingStep {
  if (service === null) return 'service';
  return asksModality(service) ? 'mode' : 'slot';
}

export function nextStep(step: BookingStep, service: ServicePublic): BookingStep {
  switch (step) {
    case 'service': return openingStep(service);
    case 'mode': return 'slot';
    case 'slot': return 'review';
    case 'review': return 'done';
    case 'done': return 'done';
  }
}

/** Back from a step, or null where there is nowhere to go (the first step, or the done screen). */
export function previousStep(step: BookingStep, service: ServicePublic, preselected: boolean): BookingStep | null {
  switch (step) {
    case 'service': return null;
    case 'mode': return preselected ? null : 'service';
    case 'slot':
      if (asksModality(service)) return 'mode';
      return preselected ? null : 'service';
    case 'review': return 'slot';
    case 'done': return null;
  }
}
