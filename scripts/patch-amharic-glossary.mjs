#!/usr/bin/env node
/**
 * AELC Amharic (Ge'ez Fidel) social / feed glossary overrides for am.ts.
 * Run after GT fill so mandatory UI terms win. Preserves {{vars}} / {vars}.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
const LOCALE = path.join(ROOT, 'src/lib/i18n/locales/am.ts');

/** Mandatory digital UX glossary (owner brief 2026-12-08). */
const GLOSSARY = {
  search: 'ፈልግ',
  notifications: 'ማሳወቂያዎች',
  profile: 'ፕሮፋይል',
  messages: 'መልዕክቶች',
  settings: 'ቅንብሮች',
  like: 'ውደድ',
  comment: 'አስተያየት ስጥ',
  comments: 'አስተያየቶች',
  share: 'አጋራ',
  post: 'ፖስት አድርግ',
  publish: 'ለጥፍ',
  seeMore: 'ተጨማሪ ይመልከቱ',
  groupContentMore: 'ተጨማሪ ይመልከቱ',
  writeComment: 'አስተያየት ይጻፉ...',
  commentPlaceholder: 'ኮሜንት ጻፍ...',
  delete: 'አጥፋ',
  edit: 'አርትዕ',
  save: 'አስቀምጥ',
  saved: 'ተቀምጧል',
  tryAgain: 'እንደገና ሞክር',
  retry: 'እንደገና ሞክር',
  shortCameraRetry: 'እንደገና ሞክር',
  shortsPublishRetry: 'እንደገና ሞክር',
  shortHubRetry: 'እንደገና ሞክር',
  tpRetry: 'እንደገና ሞክር',
  mentoringRetry: 'እንደገና ሞክር',
  report: 'ሪፖርት አድርግ',
  followers: 'ተከታዮች',
  following: 'የሚከተሏቸው',
  accompany: 'ተከተል',
  accompanyBack: 'ተመለስ ተከተል',
  shortsFollowing: 'እየተከተሉ ነው',
  poll: 'ምርጫ',
  loadMoreVideos: 'ተጨማሪ ጫን',
  bookingsLoadMore: 'ተጨማሪ ጫን',
  recSuggestedForYou: 'ለእርስዎ የተመረጠ',
  justNow: 'አሁን',
  minutesAgo: 'ደቂቃ በፊት',
  hoursAgo: 'ሰዓት በፊት',
  expand: 'አስፋ',
  assistantErrorNetwork: 'ኢንተርኔት የለም — መልሱ አልደረሰም። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።',
  authErrNetwork: 'ኢንተርኔት የለም ወይም ግንኙነትዎ ያልተረጋጋ ይመስላል። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።',
};

function escapeTs(value) {
  return JSON.stringify(value);
}

function patchLocaleFile(updates) {
  let source = fs.readFileSync(LOCALE, 'utf8');
  let patched = 0;
  for (const [key, value] of Object.entries(updates)) {
    const re = new RegExp(`^(\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}":\\s*)"(?:\\\\.|[^"\\\\])*"`, 'm');
    if (!re.test(source)) {
      console.warn(`am: key not found for glossary: ${key}`);
      continue;
    }
    source = source.replace(re, `$1${escapeTs(value)}`);
    patched += 1;
  }
  fs.writeFileSync(LOCALE, source);
  return patched;
}

const patched = patchLocaleFile(GLOSSARY);
console.log(`am glossary: patched ${patched}/${Object.keys(GLOSSARY).length}`);
