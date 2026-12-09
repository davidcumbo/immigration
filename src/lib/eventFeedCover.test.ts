import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  eventFeedCanvasCoverDataUrl,
  eventFeedCoverSrc,
  eventFeedPreferredCoverSrc,
} from './eventFeedCover';

describe('eventFeedCover', () => {
  it('prefers a country-true cover for Portugal, never a hashed foreign still', () => {
    const preferred = eventFeedPreferredCoverSrc({ countryName: 'Portugal' });
    expect(preferred).toBeTruthy();
    expect(preferred).not.toContain('kinshasa');
    expect(eventFeedCoverSrc({ city: 'Lisboa', countryName: 'Portugal' })).toBe(preferred);
  });

  it('returns null preferred when the country name is unknown', () => {
    expect(eventFeedPreferredCoverSrc({ countryName: 'Not A Country' })).toBeNull();
  });
});

describe('eventFeedCanvasCoverDataUrl', () => {
  const originalDocument = globalThis.document;

  beforeEach(() => {
    const fillRect = vi.fn();
    const fillText = vi.fn();
    const strokeRect = vi.fn();
    const beginPath = vi.fn();
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    const closePath = vi.fn();
    const fill = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const createLinearGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
    const createRadialGradient = vi.fn(() => ({ addColorStop: vi.fn() }));
    const toDataURL = vi.fn(() => 'data:image/jpeg;base64,EVENTCOVER');
    const ctx = {
      fillRect,
      fillText,
      strokeRect,
      beginPath,
      moveTo,
      lineTo,
      closePath,
      fill,
      save,
      restore,
      createLinearGradient,
      createRadialGradient,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    };
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag !== 'canvas') throw new Error(`unexpected ${tag}`);
        return {
          width: 0,
          height: 0,
          getContext: () => ctx,
          toDataURL,
        };
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalDocument) vi.stubGlobal('document', originalDocument);
  });

  it('paints a Canvas still keyed by city and country', () => {
    const a = eventFeedCanvasCoverDataUrl({ city: 'Cabinda', countryName: 'Portugal' });
    const b = eventFeedCanvasCoverDataUrl({ city: 'Cabinda', countryName: 'Portugal' });
    expect(a).toBe('data:image/jpeg;base64,EVENTCOVER');
    expect(b).toBe(a);
  });
});
