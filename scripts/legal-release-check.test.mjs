import { describe, expect, it } from 'vitest';
import { checkLegalRelease, LEGAL_PAGES } from './legal-release-check.mjs';

const TODAY = '2026-12-01';
const datesAt = (day) => ['TERMS_UPDATED', 'PRIVACY_UPDATED', 'COOKIES_UPDATED'].map((name) => `export const ${name} = '${day}';`).join('\n');
const page = (day, text) => `<html><body><time datetime="${day}">${day}</time><p>${text}</p></body></html>`;
const NEUTRAL = 'Card payments are processed by our payment partners.';
const NAMED = 'Card payments are processed by HandyPay, which uses Stripe as its payment partner.';

function build(text, day) {
  return { pages: Object.fromEntries(LEGAL_PAGES.map((name) => [name, page(day, text)])), assets: { 'terms-abc.js': `const t = "${text}";` } };
}

describe('legal-release-check: a dark release (S1, card closed)', () => {
  it('passes when the legal pages and the chunks say nothing about the processor', () => {
    expect(checkLegalRelease({ mode: 'dark', today: TODAY, ...build(NEUTRAL, '2026-10-29'), datesSource: datesAt('2026-10-29') })).toEqual([]);
  });

  it('stops a prerendered page that names HandyPay', () => {
    const problems = checkLegalRelease({ mode: 'dark', today: TODAY, ...build(NAMED, '2026-10-29'), datesSource: datesAt('2026-10-29') });
    expect(problems.filter((problem) => problem.includes('legal text leaked'))).toHaveLength(LEGAL_PAGES.length);
  });

  it('stops a language that only travels inside a JavaScript chunk', () => {
    const { pages } = build(NEUTRAL, '2026-10-29');
    const problems = checkLegalRelease({ mode: 'dark', today: TODAY, pages, assets: { 'fr-xyz.js': "t=\"HandyPay, qui s'appuie sur Stripe comme partenaire de paiement\"" }, datesSource: datesAt('2026-10-29') });
    expect(problems).toEqual(['the processor text is in fr-xyz.js']);
  });

  it('says so when a legal page is missing from the build, instead of passing', () => {
    expect(checkLegalRelease({ mode: 'dark', today: TODAY, pages: {}, assets: {}, datesSource: datesAt('2026-10-29') })).toHaveLength(LEGAL_PAGES.length);
  });
});

describe('legal-release-check: the legal step', () => {
  it('passes when the text is in and all three dates are today', () => {
    expect(checkLegalRelease({ mode: 'live', today: TODAY, ...build(NAMED, TODAY), datesSource: datesAt(TODAY) })).toEqual([]);
  });

  it('refuses yesterday\'s date in the source and in the prerendered pages', () => {
    const problems = checkLegalRelease({ mode: 'live', today: TODAY, ...build(NAMED, '2026-11-30'), datesSource: datesAt('2026-11-30') });
    expect(problems.filter((problem) => problem.includes('dates.ts'))).toHaveLength(3);
    expect(problems.filter((problem) => problem.includes('is dated'))).toHaveLength(LEGAL_PAGES.length);
  });

  it('refuses a build that still carries the withheld text', () => {
    const problems = checkLegalRelease({ mode: 'live', today: TODAY, ...build(NEUTRAL, TODAY), datesSource: datesAt(TODAY) });
    expect(problems.some((problem) => problem.includes('does not name HandyPay'))).toBe(true);
    expect(problems.some((problem) => problem.includes('no JavaScript chunk'))).toBe(true);
  });

  it('refuses a dates.ts that lost a constant', () => {
    expect(checkLegalRelease({ mode: 'live', today: TODAY, ...build(NAMED, TODAY), datesSource: "export const TERMS_UPDATED = '2026-12-01';" })).toEqual([
      'PRIVACY_UPDATED is missing in dates.ts, not 2026-12-01',
      'COOKIES_UPDATED is missing in dates.ts, not 2026-12-01',
    ]);
  });
});
