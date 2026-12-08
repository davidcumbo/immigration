#!/usr/bin/env node
/**
 * NERDC Hausa (Boko) social / feed glossary overrides for ha.ts.
 * Hooked consonants Ɓ/ɓ Ɗ/ɗ Ƙ/ƙ Ƴ/ƴ; no tone marks; imperative UI chrome.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LOCALE = path.join(ROOT, 'src/lib/i18n/locales/ha.ts');

const GLOSSARY = {
  search: 'Bincika',
  notifications: 'Sanarwowi',
  profile: 'Shafi',
  messages: 'Saƙonni',
  settings: 'Saituna',
  like: 'So',
  comment: 'Yi tsokaci',
  comments: 'Tsokaci',
  share: 'Raba',
  post: 'Wallafa',
  publish: 'Wallafa',
  seeMore: 'Duba ƙari',
  groupContentMore: 'Duba ƙari',
  writeComment: 'Rubuta sharhi...',
  commentPlaceholder: 'Rubuta sharhi...',
  delete: 'Goge',
  edit: 'Gyara',
  save: 'Ajiye',
  saved: 'An ajiye',
  tryAgain: 'Sake gwadawa',
  retry: 'Sake gwadawa',
  shortCameraRetry: 'Sake gwadawa',
  shortsPublishRetry: 'Sake gwadawa',
  shortHubRetry: 'Sake gwadawa',
  tpRetry: 'Sake gwadawa',
  mentoringRetry: 'Sake gwadawa',
  report: 'Kai ƙara',
  followers: 'Mabiya',
  following: 'Waɗanda kake bi',
  shortsFollowing: 'Kana bi',
  poll: 'Zaɓe',
  loadMoreVideos: 'Ɗauko ƙari',
  bookingsLoadMore: 'Ɗauko ƙari',
  recSuggestedForYou: 'An ba ka shawara',
  justNow: 'Yanzu-yanzu',
  minutesAgo: 'minti da suka wuce',
  hoursAgo: 'awa da suka wuce',
  expand: 'Faɗaɗa',
  assistantErrorNetwork: 'Babu intanet — amsa ba ta iso ba. Duba haɗinka ka sake gwadawa.',
  authErrNetwork: 'Babu intanet ko haɗinka ba shi da ƙarfi. Duba haɗinka ka sake gwadawa.',
  adsHandoffInvalid:
    'Wannan hanyar ba ta da inganci. Koma zuwa ads.immitrip.com ka sake zaɓan Shiga.',
};

function escapeTs(value) {
  return JSON.stringify(value);
}

function patchLocaleFile(updates) {
  let source = fs.readFileSync(LOCALE, 'utf8');
  let patched = 0;
  for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(
      `^(\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\s*)"(?:\\\\.|[^"\\\\])*"`,
      'm',
    );
    if (!re.test(source)) {
      console.warn(`ha: key not found for glossary: ${key}`);
      continue;
    }
    source = source.replace(re, `$1${escapeTs(value)}`);
    patched += 1;
  }
  fs.writeFileSync(LOCALE, source);
  return patched;
}

const patched = patchLocaleFile(GLOSSARY);
console.log(`ha glossary: patched ${patched}/${Object.keys(GLOSSARY).length}`);
