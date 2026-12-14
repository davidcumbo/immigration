/**
 * Every address that must reach the platform goes through src/lib/platform.ts (see its header):
 * the native app is this same bundle served from its own origin, where a relative "/api/…" or
 * "/media/…" is answered 404 by the phone. This test reads the whole social source and refuses:
 *
 *   1. a fetch whose address is not platformUrl(...) — except the reviewed cases listed below;
 *   2. a media element (img, video, audio, source, track, iframe) whose src or poster is not
 *      mediaSrc(...) — unless it is an absolute address written out, or a picture bundled with
 *      the app (an import of a file under src/assets);
 *   3. window.location.origin, which on the phone is the app's own origin, never the site's —
 *      links handed to someone else come from siteUrl() / siteOrigin().
 *
 * The console, Ads and Business surfaces are web-only and out of scope, as is the Service Worker.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUT_OF_SCOPE = ['src/console/', 'src/ads/', 'src/business/'];
const WEB_ONLY_FILES = new Set(['src/sw.ts']);

/** A fetch whose address is reviewed: what it is, and why it is not a platform address. */
const FETCH_ALLOWED: Readonly<Record<string, readonly string[]>> = {
  // Supabase's own absolute URLs pass straight through the client's bounded fetch.
  'src/lib/supabase.ts': ['input'],
  'src/lib/shortsClient.ts': ['...args', '`${url}/rest/v1/rpc/shorts_record_engagement`'],
  // Transports that forward whatever address their caller already resolved.
  'src/lib/configBundle.ts': ['input'],
  'src/hooks/useHomeFeed.ts': ['...args'],
  // Unread badge totals: platformUrl(SESSION_UNREAD_COUNT_ROUTE) — absolute via platform.ts.
  // The page's own document, compared with the one it booted from: a web tab's question only.
  'src/lib/deployFreshness.ts': ['`/index.html?fresh=${Date.now()}`'],
  // The Ads and Business cookie handoffs are the web's; the native app opens those sites in the browser.
  'src/pages/AdsHandoffPage.tsx': ["'/api/ads/sso/start'"],
  'src/pages/BusinessHandoffPage.tsx': ["'/api/biz/sso/start'"],
  // Staff console: Worker-minted absolute download URL (HMAC, ~10 min), already resolved.
  'src/components/console/AdminBackups.tsx': ['signed.url as string'],
};

/** window.location.origin where it genuinely means the page this code runs on. */
const PAGE_ORIGIN_ALLOWED = new Set([
  'src/lib/platform.ts',
  // Where Supabase sends the browser back after Google OAuth on the web; the app signs in natively.
  'src/pages/AuthPage.tsx',
  // Whether an anchor is this page's own, to open it in the dock instead of a navigation.
  'src/components/DesktopMessagesDock.tsx',
]);

const MEDIA_TAGS = new Set(['img', 'video', 'audio', 'source', 'track', 'iframe']);
const MEDIA_ATTRS = new Set(['src', 'poster']);
const ASSET_MODULE = /\.(?:png|jpe?g|webp|avif|gif|svg|mp3|mp4|webm|wav|ogg|ico)(?:\?[^'"]*)?$|\/assets\//i;
const ABSOLUTE = /^(?:https?:\/\/|data:|blob:)/i;

function* sourceFiles(dir = 'src'): Generator<string> {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!OUT_OF_SCOPE.some((prefix) => `${rel}/`.startsWith(prefix))) yield* sourceFiles(rel);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && !WEB_ONLY_FILES.has(rel)) {
      yield rel;
    }
  }
}

function parse(rel: string): { sf: ts.SourceFile; text: string } {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return { sf: ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS), text };
}

function where(sf: ts.SourceFile, node: ts.Node): string {
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return `${sf.fileName}:${line + 1}`;
}

function isFetchCallee(expression: ts.Expression): boolean {
  if (ts.isIdentifier(expression)) return expression.text === 'fetch' || expression.text === 'fetcher';
  return ts.isPropertyAccessExpression(expression) && expression.name.text === 'fetch';
}

function bundledPictures(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.name) continue;
    if (ts.isStringLiteral(statement.moduleSpecifier) && ASSET_MODULE.test(statement.moduleSpecifier.text)) names.add(statement.importClause.name.text);
  }
  return names;
}

/** Identifiers whose value already went through mediaSrc(...) — e.g. `const safe = mediaSrc(src)`. */
function mediaPreparedIdentifiers(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && isWrapped(node.initializer, 'mediaSrc')) {
      names.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return names;
}

function isWrittenAbsolute(expression: ts.Expression): boolean {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return ABSOLUTE.test(expression.text);
  if (ts.isTemplateExpression(expression)) return ABSOLUTE.test(expression.head.text);
  return false;
}

function isWrapped(expression: ts.Expression, wrapper: string): boolean {
  return ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === wrapper;
}

describe('platform addresses (src/lib/platform.ts)', () => {
  const files = [...sourceFiles()];

  it('reads the social source', () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain('src/components/Avatar.tsx');
  });

  it('fetches every platform address through platformUrl()', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      const { sf } = parse(rel);
      const allowed = FETCH_ALLOWED[rel] ?? [];
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && isFetchCallee(node.expression) && node.arguments.length > 0) {
          const first = node.arguments[0];
          const text = first.getText(sf);
          if (!isWrapped(first, 'platformUrl') && !allowed.includes(text)) offenders.push(`${where(sf, node)}: fetch(${text})`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(offenders).toEqual([]);
  });

  it('embeds every picture, video and frame through mediaSrc()', () => {
    const offenders: string[] = [];
    for (const rel of files.filter((file) => file.endsWith('.tsx'))) {
      const { sf } = parse(rel);
      const bundled = bundledPictures(sf);
      const prepared = mediaPreparedIdentifiers(sf);
      const visit = (node: ts.Node) => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName) && MEDIA_TAGS.has(node.tagName.text)) {
          for (const attribute of node.attributes.properties) {
            if (!ts.isJsxAttribute(attribute) || !MEDIA_ATTRS.has(attribute.name.getText(sf)) || !attribute.initializer) continue;
            const init = attribute.initializer;
            if (ts.isStringLiteral(init)) {
              if (!ABSOLUTE.test(init.text)) offenders.push(`${where(sf, attribute)}: <${node.tagName.text} ${attribute.name.getText(sf)}="${init.text}">`);
              continue;
            }
            if (!ts.isJsxExpression(init) || !init.expression) continue;
            const expression = init.expression;
            if (isWrapped(expression, 'mediaSrc') || isWrittenAbsolute(expression)) continue;
            if (ts.isIdentifier(expression) && (bundled.has(expression.text) || prepared.has(expression.text))) continue;
            offenders.push(`${where(sf, attribute)}: <${node.tagName.text} ${attribute.name.getText(sf)}={${expression.getText(sf)}}>`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    expect(offenders).toEqual([]);
  });

  it('never hands out window.location.origin as the site', () => {
    const offenders: string[] = [];
    for (const rel of files) {
      if (PAGE_ORIGIN_ALLOWED.has(rel)) continue;
      const { text } = parse(rel);
      text.split('\n').forEach((line, index) => {
        if (/\blocation\.origin\b/.test(line) && !/^\s*(?:\/\/|\*)/.test(line)) offenders.push(`${rel}:${index + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the reviewed exceptions honest', () => {
    for (const [rel, texts] of Object.entries(FETCH_ALLOWED)) {
      const { text } = parse(rel);
      for (const expected of texts) expect(text, `${rel} no longer fetches ${expected}`).toContain(`fetch(${expected}`);
    }
    for (const rel of PAGE_ORIGIN_ALLOWED) expect(fs.existsSync(path.join(ROOT, rel)), rel).toBe(true);
  });
});
