import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Locks the Inter-only typography system: no second product face, no Google UI
 * stylesheet, weights stay in 400–700 in CSS, tokens remain the source of truth.
 */
const root = resolve(__dirname, '../..');
const workspace = resolve(root, '..');

const FORBIDDEN_FACE = /\b(Manrope|Newsreader|Grand Hotel|Sora|Caveat|Iowan Old Style|Bahnschrift|Dancing Script|Segoe Script|Garamond|Roboto)\b/;
const GOOGLE_CSS = /fonts\.googleapis\.com\/css/;
const HEAVY_WEIGHT = /font-weight:\s*(?:800|900)\b/;

const SKIP_DIR = new Set(['node_modules', 'dist', 'dist-console', '.git', 'geo']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'locales') continue;
      walk(full, out);
      continue;
    }
    if (/\.(css|tsx|ts|html)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('typography audit', () => {
  it('keeps tokens.css as the Inter source of truth', () => {
    const tokens = readFileSync(resolve(root, 'lib/typography/tokens.css'), 'utf8');
    expect(tokens).toMatch(/@font-face[\s\S]*font-family:\s*"Inter"/);
    expect(tokens).toMatch(/font-weight:\s*400 700/);
    expect(tokens).toMatch(/font-display:\s*swap/);
    expect(tokens).toMatch(/--type-body-size:\s*16/);
    expect(tokens).toMatch(/--type-page-title-size:\s*28/);
    expect(tokens).toMatch(/--type-heading-leading:\s*1\.2/);
    expect(tokens).toMatch(/--type-body-leading:\s*1\.5/);
  });

  it('refuses second product faces and Google UI stylesheets in product sources', () => {
    const files = walk(join(workspace, 'src')).concat(
      join(workspace, 'index.html'),
      join(workspace, 'public/offline.html'),
    );
    const faceHits: string[] = [];
    const googleHits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const rel = relative(workspace, file);
      for (const [i, line] of text.split('\n').entries()) {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('#')) {
          continue;
        }
        if (FORBIDDEN_FACE.test(line) && !/not\.to(Match|Contain)/.test(line)) {
          faceHits.push(`${rel}:${i + 1}: ${trimmed.slice(0, 120)}`);
        }
        if (GOOGLE_CSS.test(line)) {
          googleHits.push(`${rel}:${i + 1}`);
        }
      }
    }
    expect(faceHits, faceHits.join('\n')).toEqual([]);
    expect(googleHits, googleHits.join('\n')).toEqual([]);
  });

  it('keeps CSS font-weight declarations inside 400–700', () => {
    const hits: string[] = [];
    for (const file of walk(join(workspace, 'src')).filter((f) => f.endsWith('.css'))) {
      const text = readFileSync(file, 'utf8');
      const rel = relative(workspace, file);
      for (const [i, line] of text.split('\n').entries()) {
        if (HEAVY_WEIGHT.test(line)) hits.push(`${rel}:${i + 1}`);
      }
    }
    expect(hits, hits.join('\n')).toEqual([]);
  });
});
