import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const failures = [];
const sourceFiles = [];

function fail(message) {
  failures.push(message);
}

function walk(relativeDirectory) {
  const absoluteDirectory = path.join(ROOT, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) return;
  for (const entry of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const relative = path.posix.join(relativeDirectory.replaceAll('\\', '/'), entry.name);
    if (entry.isDirectory()) {
      walk(relative);
    } else if (/\.(?:ts|tsx|js|jsx)$/.test(entry.name) && !/\.(?:test|spec)\.[^.]+$/.test(entry.name)) {
      sourceFiles.push(relative);
    }
  }
}

walk('src');
walk('worker');
walk('functions');
sourceFiles.push('server.ts');

const allowedHtmlSinks = new Map([
  ['src/components/BusinessPage.tsx', ['sanitizeHtml(post.content)']],
  ['src/components/PostCard.tsx', ['sanitizeHtmlWithPublicIds', '__html: processedContent']],
  ['src/components/PostCoverView.tsx', ['__html: sanitizeHtml(contentHtml)']],
  ['src/components/PostSlideView.tsx', ['sanitizeHtml(slide.content', '__html: html']],
]);

const safeHrefFunctions = new Set([
  'safeExternalHref',
  'safeContactHref',
  'safeWhatsAppHref',
  'safeInstagramHref',
]);

function location(node, sourceFile, relative) {
  const point = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return `${relative}:${point.line + 1}:${point.character + 1}`;
}

function jsxAttribute(attributes, name) {
  return attributes.properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.text === name,
  );
}

function attributeText(attribute, sourceFile) {
  if (!attribute?.initializer) return '';
  if (ts.isStringLiteral(attribute.initializer)) return attribute.initializer.text;
  if (ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression) {
    return attribute.initializer.expression.getText(sourceFile);
  }
  return attribute.initializer.getText(sourceFile);
}

function isSafeDynamicHref(expression, relative) {
  if (ts.isStringLiteralLike(expression)) {
    const value = expression.text.trim().toLowerCase();
    return !/^(?:javascript|vbscript|data):/.test(value);
  }
  if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression)) {
    return safeHrefFunctions.has(expression.expression.text);
  }
  if (ts.isTemplateExpression(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    const text = expression.getText();
    if (/^([\u0060])?[#/]/.test(text.replace(/^\u0060/, ''))) return true;
    return relative === 'src/components/AdminUserDetail.tsx'
      && text.includes('https://www.google.com/maps?q=');
  }
  if (ts.isIdentifier(expression)) {
    return (relative === 'src/pages/MyJourneyPage.tsx' && expression.text === 'validatedHref')
      || (relative === 'src/components/JourneyShareModal.tsx' && expression.text === 'qrCodeUrl');
  }
  return false;
}

const htmlSinkCounts = new Map();

for (const relative of sourceFiles) {
  const absolute = path.join(ROOT, relative);
  const text = fs.readFileSync(absolute, 'utf8');
  const kind = relative.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(relative, text, ts.ScriptTarget.Latest, true, kind);

  function inspect(node) {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
      fail(`${location(node, sourceFile, relative)}: new Function is forbidden`);
    }

    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'innerHTML') {
        fail(`${location(node, sourceFile, relative)}: direct innerHTML assignment is forbidden; use sanitizeHtml`);
      }
      if (
        ts.isPropertyAccessExpression(node.left)
        && node.left.name.text === 'href'
        && /(?:^|\.)(?:window\.)?location$/.test(node.left.expression.getText(sourceFile))
        && !(ts.isStringLiteralLike(node.right) && node.right.text.startsWith('/'))
      ) {
        fail(`${location(node, sourceFile, relative)}: dynamic location.href assignment is forbidden`);
      }
    }

    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sourceFile);
      if (callee === 'eval' || callee.endsWith('.document.write') || callee === 'document.write') {
        fail(`${location(node, sourceFile, relative)}: executable string/HTML sink is forbidden`);
      }
      if (callee.endsWith('.insertAdjacentHTML')) {
        fail(`${location(node, sourceFile, relative)}: insertAdjacentHTML is forbidden; use sanitized rendering`);
      }
      if (
        (callee === 'setTimeout' || callee === 'setInterval' || callee.endsWith('.setTimeout') || callee.endsWith('.setInterval'))
        && node.arguments[0]
        && ts.isStringLiteralLike(node.arguments[0])
      ) {
        fail(`${location(node, sourceFile, relative)}: string timers are forbidden`);
      }
      if (callee === 'window.open' && relative !== 'src/lib/safeUrl.ts') {
        fail(`${location(node, sourceFile, relative)}: window.open must go through openSafeExternalUrl`);
      }
      if (relative === 'worker/index.ts' && callee === 'request.json') {
        fail(`${location(node, sourceFile, relative)}: request.json must use readBoundedJson`);
      }
    }

    // The Redis client is centralized in worker/cache/redis.ts, which is the only place
    // the Upstash credentials are read and the only place the fail-open/no-retry/timeout
    // invariants are applied. A second client anywhere would silently opt out of all three.
    // Importing it under src/ would additionally put the REST token in the browser bundle.
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)
      && node.moduleSpecifier.text.startsWith('@upstash/redis')
      && relative !== 'worker/cache/redis.ts'
    ) {
      fail(`${location(node, sourceFile, relative)}: @upstash/redis may only be imported by worker/cache/redis.ts`);
    }

    if (ts.isJsxAttribute(node) && node.name.text === 'dangerouslySetInnerHTML') {
      htmlSinkCounts.set(relative, (htmlSinkCounts.get(relative) || 0) + 1);
      if (!allowedHtmlSinks.has(relative)) {
        fail(`${location(node, sourceFile, relative)}: new dangerouslySetInnerHTML sink is forbidden`);
      }
    }

    if (ts.isJsxOpeningLikeElement(node) && node.tagName.getText(sourceFile) === 'a') {
      const href = jsxAttribute(node.attributes, 'href');
      const target = jsxAttribute(node.attributes, 'target');
      const rel = jsxAttribute(node.attributes, 'rel');
      if (href?.initializer && ts.isJsxExpression(href.initializer) && href.initializer.expression) {
        if (!isSafeDynamicHref(href.initializer.expression, relative)) {
          fail(`${location(href, sourceFile, relative)}: dynamic href must use a safeUrl helper`);
        }
      } else if (href && /^(?:javascript|vbscript|data):/i.test(attributeText(href, sourceFile).trim())) {
        fail(`${location(href, sourceFile, relative)}: executable link scheme is forbidden`);
      }
      if (attributeText(target, sourceFile) === '_blank') {
        const relValue = attributeText(rel, sourceFile).toLowerCase();
        if (!relValue.includes('noopener') || !relValue.includes('noreferrer')) {
          fail(`${location(node, sourceFile, relative)}: target=_blank requires noopener noreferrer`);
        }
      }
    }

    ts.forEachChild(node, inspect);
  }
  inspect(sourceFile);

  if (allowedHtmlSinks.has(relative)) {
    const count = htmlSinkCounts.get(relative) || 0;
    if (count !== 1) fail(`${relative}: expected exactly one reviewed HTML sink, found ${count}`);
    for (const required of allowedHtmlSinks.get(relative)) {
      if (!text.includes(required)) fail(`${relative}: reviewed HTML sink lost required sanitizer invariant: ${required}`);
    }
  }
}

function requireText(relative, requiredParts) {
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  for (const required of requiredParts) {
    if (!text.includes(required)) fail(`${relative}: missing mandatory security invariant: ${required}`);
  }
}

requireText('src/main.tsx', ['installTextInputSecurity', 'installTextInputSecurity();']);
requireText('src/lib/sanitize.ts', ['DOMPurify.sanitize', 'ALLOWED_TAGS', 'ALLOWED_ATTR']);
requireText('src/lib/safeUrl.ts', ['safeExternalHref', 'noopener,noreferrer']);
requireText('worker/index.ts', ['readBoundedJson', 'sanitizeAiContents', 'hasExpectedFileSignature']);
requireText('server.ts', ['express.json({ limit: MAX_JSON_BYTES })', 'sanitizeAiContents']);
requireText('public/_headers', [
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  'X-Content-Type-Options: nosniff',
  'Strict-Transport-Security:',
]);
requireText('wrangler.worker.jsonc', ['"workers_dev": false']);
// The cache must stay fail-open and must never become a second single point of failure.
requireText('worker/cache/redis.ts', ['retry: false', 'REDIS_TIMEOUT_MS', 'cacheIsEnabled']);
// Redis holds derived data only; Postgres stays the source of truth. A cache write failure
// must never turn a successful database read into a user-facing error.
requireText('worker/cache/cache.ts', ['cacheGetOrSet', 'validate(fresh)']);
requireText('supabase/migrations/20260825120000_security_inheritance_guardrails.sql', [
  'CREATE EVENT TRIGGER inherit_platform_table_security',
  'ENABLE ROW LEVEL SECURITY',
  'public.configure_platform_table_security',
]);
requireText('SECURITY.md', ['Security inheritance contract', 'npm run security:check']);

if (failures.length) {
  console.error('Security gate failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Security gate passed: ${sourceFiles.length} source files and all mandatory invariants checked.`);
