#!/usr/bin/env node
/**
 * The platform's own vocabulary.
 *
 * WHY. HIMMIH TRIP names its own features in its own words (owner's rule, 2026-11-07). The code base
 * must not read as copied from another platform or as produced with an outside writing tool: no
 * comparison with another product, no identifier, file, CSS class or test named after one, and no
 * trace of an authoring tool. Real integrations stay, under internal names (`externalShare`,
 * `externalVideo`, `memberLinks` …); the outside service's name remains only where that service, a
 * protocol or production data requires it.
 *
 * WHAT IT READS. Every tracked (or new, not ignored) file, by `git ls-files`; outside a git checkout
 * it walks the directory instead. `.git` and `node_modules` are never read. Its path is checked
 * always; its text is checked unless it is media, binary (a NUL byte in a file that is not source
 * text — a source file is read even when a fixture puts a NUL in it), or listed in EXCLUDED_PATHS below.
 *
 * WHAT IT REFUSES. A name from TERMS (case-insensitive) anywhere in a checked path or line, unless an
 * entry in `scripts/vocabulary-allowlist.mjs` names that file and an exact token on that line which
 * contains the match. Each entry says why it is required. An entry that no longer matches anything
 * fails the check too, so the list can only describe what is really there.
 *
 * HOW TO PASS. Rename the thing in our own words. Add an allowlist entry only for a required
 * integration point (see the categories in the allowlist file), with the file, the exact token and
 * the reason.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The names that may not appear. `bounded` names are also ordinary words or fragments of words
 * (Uberlândia, telegrama, tpInterests, discordar …): they count only as a whole word or as one part
 * of a camelCase / snake_case identifier. The others count anywhere, inside any identifier.
 */
export const TERMS = [
  { name: 'Instagram', pattern: 'instagram' },
  { name: 'Facebook', pattern: 'facebook' },
  { name: 'Reddit', pattern: 'reddit' },
  { name: 'Twitter', pattern: 'twitter' },
  { name: 'TikTok', pattern: 'tik-?tok' },
  { name: 'WhatsApp', pattern: 'whatsapp' },
  { name: 'LinkedIn', pattern: 'linkedin' },
  { name: 'YouTube', pattern: 'youtube' },
  { name: 'Snapchat', pattern: 'snapchat' },
  { name: 'Vimeo', pattern: 'vimeo' },
  { name: 'Spotify', pattern: 'spotify' },
  { name: 'Netflix', pattern: 'netflix' },
  { name: 'Airbnb', pattern: 'airbnb' },
  { name: 'Glassdoor', pattern: 'glassdoor' },
  { name: 'ChatGPT', pattern: 'chat-?gpt' },
  { name: 'OpenAI', pattern: 'open-?ai' },
  { name: 'Anthropic', pattern: 'anthropic' },
  { name: 'Claude', pattern: 'claude' },
  { name: 'Gemini', pattern: 'gemini' },
  { name: 'Copilot', pattern: 'copilot' },
  { name: 'Midjourney', pattern: 'midjourney' },
  { name: 'DeepSeek', pattern: 'deepseek' },
  { name: 'Telegram', pattern: 'telegram', bounded: true },
  { name: 'Pinterest', pattern: 'pinterest', bounded: true },
  { name: 'Discord', pattern: 'discord', bounded: true },
  // Capitalised only: "a twitch" is an ordinary word in comments about motion.
  { name: 'Twitch', pattern: 'Twitch', bounded: true, caseSensitive: true },
  { name: 'Tumblr', pattern: 'tumblr', bounded: true },
  { name: 'Quora', pattern: 'quora', bounded: true },
  { name: 'Kwai', pattern: 'kwai', bounded: true },
  { name: 'Tinder', pattern: 'tinder', bounded: true },
  { name: 'Bumble', pattern: 'bumble', bounded: true },
  { name: 'Uber', pattern: 'uber', bounded: true },
  { name: 'Bluesky', pattern: 'bluesky', bounded: true },
  { name: 'Mastodon', pattern: 'mastodon', bounded: true },
  { name: 'Perplexity', pattern: 'perplexity', bounded: true },
  { name: 'Grok', pattern: 'grok', bounded: true },
  { name: 'GPT', pattern: 'gpt', bounded: true },
];

/** Read neither path nor text: tooling state and installed packages. */
const NEVER_READ = ['.git/', 'node_modules/'];

/**
 * Paths whose TEXT is not read (their path still is). Each is required as it is.
 */
export const EXCLUDED_PATHS = [
  // Applied in production and recorded there by their exact text: never edited, not even a comment.
  { prefix: 'supabase/migrations/', why: 'applied in production and recorded by exact text' },
  // Generated geographic reference data (place names from the public gazetteer it is built from).
  { prefix: 'public/geo/', why: 'third-party generated geo data' },
  // A third-party web page saved with the cover photo it lists (source reference, kept verbatim).
  { prefix: 'post covers/iphone-de-viagem.htm', why: 'saved third-party page' },
  // Lockfiles list third-party package names and integrity hashes.
  { prefix: 'package-lock.json', why: 'third-party package names and hashes' },
  { prefix: 'bun.lock', why: 'third-party package names and hashes' },
  // This check's own term list, allowlist and test name what they forbid.
  { prefix: 'scripts/vocabulary-audit.mjs', why: 'the term list itself' },
  { prefix: 'scripts/vocabulary-audit.test.mjs', why: 'fixtures for the term list' },
  { prefix: 'scripts/vocabulary-allowlist.mjs', why: 'the allowlisted tokens themselves' },
];

/** Paths whose NAME is required as it is (the name is fixed by the tool that reads it). */
export const PATH_ALLOWLIST = [
  { prefix: 'supabase/migrations/', why: 'migration file names are recorded in production' },
  { prefix: '.claude/settings.json', why: 'the editor tool reads its project settings from this fixed path' },
];

const MEDIA = /\.(png|jpe?g|webp|avif|gif|bmp|ico|icns|svg|mp4|webm|mov|m4a|mp3|wav|ogg|aac|pdf|woff2?|ttf|otf|eot|zip|gz|br|jar|keystore|car|pbf|wasm|bin|psd|ai|sketch|fig|heic)$/i;

/** Source and document text: read even when it carries a NUL byte (a test fixture can). */
const SOURCE_TEXT = /\.(c?[jt]sx?|mjs|mts|cts|json|jsonc|md|mdx|sql|sh|css|html?|txt|toml|ya?ml|xml|py|kt|swift|java|gradle|plist|env|example)$/i;

const WORD_CHAR = /[\p{L}\p{N}]/u;
const LOWER_OR_DIGIT = /[\p{Ll}\p{N}]/u;
const LOWER = /\p{Ll}/u;
const UPPER = /\p{Lu}/u;

/** Whether the match at [start, end) of `line` is a whole word or a whole identifier part. */
function bounded(line, start, end) {
  const before = start > 0 ? line[start - 1] : '';
  const after = end < line.length ? line[end] : '';
  // Left: start of a word, or a camelCase hump (lower-case before, capital at the start).
  const leftOk = !before || !WORD_CHAR.test(before) || (LOWER_OR_DIGIT.test(before) && UPPER.test(line[start]));
  // Right: anything but a lower-case letter continuing the same word.
  const rightOk = !after || !LOWER.test(after);
  return leftOk && rightOk;
}

const compiled = TERMS.map((term) => ({
  ...term,
  re: new RegExp(term.pattern, term.caseSensitive ? 'g' : 'gi'),
}));

/** Every forbidden name in one line: [{ term, start, end }]. */
export function findTerms(line) {
  const found = [];
  for (const term of compiled) {
    term.re.lastIndex = 0;
    let m;
    while ((m = term.re.exec(line))) {
      const start = m.index;
      const end = start + m[0].length;
      if (term.bounded && !bounded(line, start, end)) continue;
      found.push({ term: term.name, start, end });
    }
  }
  // One name per place: "ChatGPT" is not also reported as "GPT".
  return found.filter((hit) => !found.some((other) => other !== hit && other.start <= hit.start && other.end >= hit.end
    && other.end - other.start > hit.end - hit.start));
}

/** The tokens one file may carry, from an allowlist: Map<file, [{ token, entry }]>. */
function indexAllowlist(allowlist) {
  const byFile = new Map();
  for (const entry of allowlist) {
    for (const file of [].concat(entry.file)) {
      for (const token of entry.tokens) {
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file).push({ token, entry, file, used: false });
      }
    }
  }
  return byFile;
}

function covered(line, hit, tokens) {
  for (const allowed of tokens) {
    let from = 0;
    let at;
    while ((at = line.indexOf(allowed.token, from)) !== -1) {
      if (at <= hit.start && at + allowed.token.length >= hit.end) {
        allowed.used = true;
        return true;
      }
      from = at + 1;
    }
  }
  return false;
}

const startsWithAny = (file, list) => list.some((item) => file === item.prefix || (item.prefix.endsWith('/') && file.startsWith(item.prefix)));

/** The files to read, relative to root, with forward slashes. */
export function listFiles(root) {
  let out = null;
  if (fs.existsSync(path.join(root, '.git'))) {
    try {
      out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      out = null;
    }
  }
  if (out !== null) {
    return [...new Set(out.split('\0').filter(Boolean))]
      .filter((file) => !NEVER_READ.some((dir) => file.startsWith(dir) || file.includes(`/${dir}`)))
      .filter((file) => fs.existsSync(path.join(root, file)) && fs.statSync(path.join(root, file)).isFile());
  }
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (NEVER_READ.includes(`${entry.name}/`)) continue;
        walk(rel);
      } else if (entry.isFile()) files.push(rel);
    }
  };
  walk('');
  return files.sort();
}

/**
 * Scan `files` under `root`. Returns { problems, stale } — every forbidden name outside the
 * allowlist, and every allowlist token that matched nothing.
 */
export function scan({ root, files, allowlist }) {
  const byFile = indexAllowlist(allowlist);
  const problems = [];
  for (const file of files) {
    const tokens = byFile.get(file) ?? [];
    if (!startsWithAny(file, PATH_ALLOWLIST)) {
      for (const hit of findTerms(file)) problems.push({ file, line: 0, term: hit.term, text: file });
    }
    if (MEDIA.test(file) || startsWithAny(file, EXCLUDED_PATHS)) continue;
    const bytes = fs.readFileSync(path.join(root, file));
    if (!SOURCE_TEXT.test(file) && bytes.subarray(0, 8192).includes(0)) continue;
    const lines = bytes.toString('utf8').split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const hit of findTerms(line)) {
        if (covered(line, hit, tokens)) continue;
        const from = Math.max(0, hit.start - 40);
        problems.push({ file, line: index + 1, term: hit.term, text: line.slice(from, hit.end + 40).trim() });
      }
    });
  }
  const scanned = new Set(files);
  const stale = [];
  for (const [file, tokens] of byFile) {
    for (const allowed of tokens) {
      if (!allowed.used) stale.push({ file, token: allowed.token, missing: !scanned.has(file) });
    }
  }
  return { problems, stale };
}

async function main() {
  const root = process.cwd();
  const allowlistPath = path.join(root, 'scripts/vocabulary-allowlist.mjs');
  const allowlist = fs.existsSync(allowlistPath) ? (await import(pathToFileURL(allowlistPath).href)).ALLOWLIST : [];
  const files = listFiles(root);
  const { problems, stale } = scan({ root, files, allowlist });
  if (problems.length || stale.length) {
    if (problems.length) {
      console.error(`vocabulary-audit: ${problems.length} name${problems.length === 1 ? '' : 's'} of another platform or tool outside the allowlist:`);
      for (const p of problems.slice(0, 200)) console.error(`  ${p.file}${p.line ? `:${p.line}` : ' (file name)'} [${p.term}] ${p.text}`);
      if (problems.length > 200) console.error(`  … and ${problems.length - 200} more`);
      console.error('Name it in HIMMIH TRIP\'s own words. Only a required integration point goes in scripts/vocabulary-allowlist.mjs, with its reason.');
    }
    if (stale.length) {
      console.error(`vocabulary-audit: ${stale.length} allowlist token${stale.length === 1 ? '' : 's'} no longer found (remove them):`);
      for (const s of stale) console.error(`  ${s.file}: ${JSON.stringify(s.token)}${s.missing ? ' (file not found)' : ''}`);
    }
    process.exit(1);
  }
  console.log(`vocabulary-audit: ${files.length} files use the platform's own vocabulary`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
