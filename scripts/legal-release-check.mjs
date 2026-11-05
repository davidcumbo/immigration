/**
 * Proves, on a finished build, which legal text a deploy would publish (docs/runbooks/handypay.md, section 3a).
 *
 *   node scripts/legal-release-check.mjs dark [dist]   S1, card closed: the Terms, Privacy and Cookies must NOT name
 *                                                       HandyPay or its payment partner (the text goes out later)
 *   node scripts/legal-release-check.mjs live [dist]   the legal step: they MUST, and the three dates in
 *                                                       src/content/legal/dates.ts must be today's (UTC)
 *
 * Both deploy commands rebuild the legal pages from the source (`cf:deploy` and `pages:deploy` each run the
 * prerender), so the guard lives in the source and this script reads the build, not the intention. The Portuguese
 * page is prerendered in dist/*.html; the other three languages travel inside the JavaScript chunks, so those are
 * read too. Exit 0 = the build matches the mode; 1 = it does not (stop, do not upload).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LEGAL_PAGES = ['terms.html', 'privacy.html', 'cookies.html'];
/** How the Terms name the processor (and Stripe behind it), in the four languages: only the card payments paragraph says it. */
const PROCESSOR_TEXT = /HandyPay, (?:que utiliza|which uses|qui s'appuie)/;
const DATE_NAMES = ['TERMS_UPDATED', 'PRIVACY_UPDATED', 'COOKIES_UPDATED'];

function dateOf(datesSource, name) {
  const match = new RegExp(`export const ${name} = '(\\d{4}-\\d{2}-\\d{2})'`).exec(datesSource);
  return match ? match[1] : null;
}

/**
 * @param {{ mode: 'dark' | 'live', today: string, pages: Record<string, string>, assets: Record<string, string>, datesSource: string }} input
 * @returns {string[]} what is wrong; empty when the build matches the mode
 */
export function checkLegalRelease({ mode, today, pages, assets, datesSource }) {
  const problems = [];
  for (const name of LEGAL_PAGES) {
    const html = pages[name];
    if (html === undefined) {
      problems.push(`${name} is missing from the build`);
      continue;
    }
    const names = /HandyPay/.test(html);
    if (mode === 'dark' && names) problems.push(`${name} names HandyPay: the legal text leaked into a dark release`);
    if (mode === 'live' && !names) problems.push(`${name} does not name HandyPay: the legal text is not in this build`);
    if (mode === 'live') {
      // The prerender writes React's attribute spelling (dateTime), so the match ignores case.
      const dates = [...html.matchAll(/datetime="(\d{4}-\d{2}-\d{2})"/gi)].map((match) => match[1]);
      if (!dates.includes(today)) problems.push(`${name} is dated ${dates.join(', ') || 'nothing'}, not ${today}`);
    }
  }
  const chunksWithText = Object.keys(assets).filter((name) => PROCESSOR_TEXT.test(assets[name]));
  if (mode === 'dark' && chunksWithText.length > 0) problems.push(`the processor text is in ${chunksWithText.join(', ')}`);
  if (mode === 'live' && chunksWithText.length === 0) problems.push('no JavaScript chunk carries the processor text, so the other three languages would not show it');
  if (mode === 'live') {
    for (const name of DATE_NAMES) {
      const value = dateOf(datesSource, name);
      if (value !== today) problems.push(`${name} is ${value ?? 'missing'} in dates.ts, not ${today}`);
    }
  }
  return problems;
}

function readBuild(distDir) {
  const pages = Object.fromEntries(
    LEGAL_PAGES.flatMap((name) => {
      try {
        return [[name, readFileSync(path.join(distDir, name), 'utf8')]];
      } catch {
        return [];
      }
    }),
  );
  const assetsDir = path.join(distDir, 'assets');
  const assets = Object.fromEntries(
    readdirSync(assetsDir)
      .filter((name) => name.endsWith('.js'))
      .map((name) => [name, readFileSync(path.join(assetsDir, name), 'utf8')]),
  );
  return { pages, assets };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode !== 'dark' && mode !== 'live') {
    console.error('usage: node scripts/legal-release-check.mjs dark|live [distDir]');
    process.exit(2);
  }
  const { pages, assets } = readBuild(path.resolve(process.argv[3] ?? 'dist'));
  const datesSource = readFileSync(path.resolve('src/content/legal/dates.ts'), 'utf8');
  const problems = checkLegalRelease({ mode, today: new Date().toISOString().slice(0, 10), pages, assets, datesSource });
  for (const problem of problems) console.error(`legal-release-check (${mode}): ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`legal-release-check (${mode}): ok`);
}
