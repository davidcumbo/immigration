import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

// There is no rendering harness for these pages, so the property is checked in the source:
// a document is only ever analysed from its real file, never from a stand-in.
const JOURNEY = readSource('src/pages/MyJourneyPage.tsx');
const PREP = readSource('src/components/journey/JourneyPrepTab.tsx');

describe('journey document analysis only runs on a document the model actually receives', () => {
  it('has no placeholder-image fallback and no "simulated analysis" instruction', () => {
    expect(JOURNEY).not.toContain('iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'); // the 1×1 PNG stand-in
    expect(JOURNEY).not.toMatch(/análise simulada/i);
    expect(JOURNEY).not.toContain('isFallback');
  });

  it('returns before the AI call when the file cannot be fetched or prepared', () => {
    const start = JOURNEY.indexOf('const analyzeDocument = async');
    const analyze = JOURNEY.slice(start, JOURNEY.indexOf('const fileToBase64 = async', start));
    const fetchFailure = analyze.indexOf("addToast(t('aiDocFetchFailed'), 'error')");
    const prepare = analyze.indexOf('prepareAiInlineFile(blob)');
    const aiCall = analyze.indexOf('generateContent(');

    expect(start).toBeGreaterThan(-1);
    expect(fetchFailure).toBeGreaterThan(-1);
    expect(prepare).toBeGreaterThan(fetchFailure);
    expect(aiCall).toBeGreaterThan(prepare);
  });

  it('prepares interview attachments through the same shared helper', () => {
    expect(PREP).toContain('prepareAiInlineFile(blob)');
    expect(PREP).not.toContain('resizeImageToBase64');
  });
});
