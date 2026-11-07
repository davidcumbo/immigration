import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findTerms, listFiles, scan } from './vocabulary-audit.mjs';
import { ALLOWLIST } from './vocabulary-allowlist.mjs';

const script = path.resolve('scripts/vocabulary-audit.mjs');
const dirs = [];
const project = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vocabulary-audit-'));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
};
const run = (dir) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (error) {
    return { code: error.status, out: `${error.stdout}${error.stderr}` };
  }
};
const names = (line) => findTerms(line).map((hit) => hit.term);
const scanOf = (files, allowlist = []) => {
  const root = project(files);
  return scan({ root, files: listFiles(root), allowlist });
};

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('vocabulary-audit terms', () => {
  it('finds a name inside identifiers, file names and comparisons', () => {
    expect(names('class RedditNavigationManager {}')).toEqual(['Reddit']);
    expect(names('export const safeInstagramHref = 1;')).toEqual(['Instagram']);
    expect(names('function streamClaude() {}')).toEqual(['Claude']);
    expect(names('<YouTubePlayer />')).toEqual(['YouTube']);
    expect(names('// laid out as on Twitter/X')).toEqual(['Twitter']);
    expect(names('ChatGPT Image 31 de jul.png')).toContain('ChatGPT');
    expect(names('uberRide, UberEats, uber')).toEqual(['Uber', 'Uber', 'Uber']);
  });

  it('leaves ordinary words that only contain a bounded name', () => {
    for (const line of [
      "'Universidade Federal de Uberlândia'",
      "t('tpInterestsLabel')",
      "t('shortHubError')",
      'exuberante',
      'Há um teste que falha se as camadas discordarem.',
      'enviar um telegrama',
      'visible as a twitch each time',
      'Llamada a la acción',
    ]) expect(names(line)).toEqual([]);
  });
});

describe('vocabulary-audit scan', () => {
  it('refuses a name outside the allowlist, with its file and line', () => {
    const { problems } = scanOf({ 'src/a.ts': 'const a = 1;\n// Same layout as the Instagram grid\n' });
    expect(problems).toEqual([expect.objectContaining({ file: 'src/a.ts', line: 2, term: 'Instagram' })]);
  });

  it('allows only the names inside an allowlisted token, in its own file', () => {
    const files = {
      'src/embed.ts': "const url = 'https://www.youtube.com/embed/'; // YouTube-style player\n",
      'src/other.ts': "const url = 'https://www.youtube.com/embed/';\n",
    };
    const { problems, stale } = scanOf(files, [{ file: 'src/embed.ts', tokens: ['www.youtube.com'], why: 'host' }]);
    expect(problems.map((p) => `${p.file}:${p.line}`)).toEqual(['src/embed.ts:1', 'src/other.ts:1']);
    expect(problems[0].text).toContain('YouTube-style');
    expect(stale).toEqual([]);
  });

  it('reports an allowlist token that no longer matches, so the list stays true', () => {
    const { problems, stale } = scanOf({ 'src/a.ts': 'const a = 1;\n' }, [
      { file: 'src/a.ts', tokens: ['youtube_url'], why: 'database' },
      { file: 'src/gone.ts', tokens: ['youtube_url'], why: 'database' },
    ]);
    expect(problems).toEqual([]);
    expect(stale).toEqual([
      { file: 'src/a.ts', token: 'youtube_url', missing: false },
      { file: 'src/gone.ts', token: 'youtube_url', missing: true },
    ]);
  });

  it('checks file names, including media, but reads no media, migrations, .git or node_modules', () => {
    const { problems } = scanOf({
      'icons/ChatGPT Image 12.png': 'Instagram',
      'supabase/migrations/20260903140000_paths_youtube_enrichment.sql': '-- youtube_title',
      'node_modules/pkg/index.js': 'instagram',
      '.git/HEAD': 'ref: refs/heads/claude/branch',
      'docs/ok.md': 'HIMMIH TRIP',
    });
    expect(problems).toEqual([expect.objectContaining({ file: 'icons/ChatGPT Image 12.png', line: 0 })]);
  });

  it('reads a source file even when a fixture in it carries a NUL byte', () => {
    const { problems } = scanOf({
      'src/a.test.ts': "const q = 'job\\u0000x';\nconst evil = 'job\u0000x';\n// YouTube-style grid\n",
      'assets/blob.dat': 'x\u0000 Instagram',
    });
    expect(problems).toEqual([expect.objectContaining({ file: 'src/a.test.ts', line: 3, term: 'YouTube' })]);
  });

  it('fails the run on a finding and passes a clean project', () => {
    const dirty = run(project({ 'src/feed.ts': '// Reddit-style navigation\n' }));
    expect(dirty.code).toBe(1);
    expect(dirty.out).toContain('src/feed.ts:1 [Reddit]');
    const clean = run(project({ 'src/feed.ts': '// Route-tree navigation\n' }));
    expect(clean.code).toBe(0);
  });
});

describe('vocabulary-audit on this repository', () => {
  it('passes, and every allowlist entry names existing files, its tokens and a reason', () => {
    const result = run(process.cwd());
    expect(result.out).toContain("use the platform's own vocabulary");
    expect(result.code).toBe(0);
    for (const entry of ALLOWLIST) {
      for (const file of [].concat(entry.file)) expect(fs.existsSync(file), file).toBe(true);
      expect(entry.tokens.length).toBeGreaterThan(0);
      expect(entry.why).toMatch(/^(host|protocol|agent|vendor|label|database|data|deploy|tool)\b/);
    }
  }, 60_000);

  it('runs inside security:check', () => {
    const scripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;
    expect(scripts['security:check']).toContain('node scripts/vocabulary-audit.mjs');
  });
});
