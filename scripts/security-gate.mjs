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
  ['src/components/PollDetailView.tsx', ['sanitizeHtmlWithPublicIds(post.content)', '__html: processedContent']],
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

// ---------------------------------------------------------------------------
// The /api/public/ namespace.
//
// Every other /api/ route begins with a getUserId() check; these deliberately do not, so the
// set of them has to stay small, declared in one place, and individually reviewed. The check
// below fails the build if a route handler mentions an /api/public/ path that is not
// registered in PUBLIC_API_PATHS — which is exactly how an unauthenticated endpoint would
// otherwise get added without anyone noticing it had been.
// ---------------------------------------------------------------------------
{
  const workerSource = fs.readFileSync(path.join(ROOT, 'worker/index.ts'), 'utf8');
  const declaration = workerSource.match(/const PUBLIC_API_PATHS = new Set\(\[([\s\S]*?)\]\)/);
  if (!declaration) {
    fail('worker/index.ts: PUBLIC_API_PATHS declaration is missing');
  } else {
    const declared = new Set(
      Array.from(declaration[1].matchAll(/"([^"]+)"/g), (match) => match[1]),
    );
    const referenced = new Set(
      // Requires at least one character after the final slash, so the bare namespace
      // prefix used for the routing check itself ("/api/public/") does not get flagged
      // as an undeclared route.
      Array.from(workerSource.matchAll(/"(\/api\/public\/[^"/][^"]*)"/g), (match) => match[1]),
    );
    for (const route of referenced) {
      if (!declared.has(route)) {
        fail(`worker/index.ts: ${route} is not registered in PUBLIC_API_PATHS — an unauthenticated route must be declared and reviewed`);
      }
    }
  }
}

// The public surface reads through SECURITY DEFINER RPCs with the anon key. A service-role
// credential must never appear on this path: the Worker holds none, and adding one would give
// a route that serves anonymous callers the ability to read anything in the database.
requireText('worker/cache/publicSurface.ts', ['SUPABASE_ANON_KEY']);
{
  const publicSurface = fs.readFileSync(path.join(ROOT, 'worker/cache/publicSurface.ts'), 'utf8');
  if (publicSurface.includes('SERVICE_ROLE')) {
    fail('worker/cache/publicSurface.ts: the anonymous surface must never use a service-role credential');
  }
}

// The sitemap Pages Function reaches the database through the Worker service binding. It must
// not reacquire database credentials of its own — that is what made it break silently when
// anon access was revoked.
{
  const sitemap = fs.readFileSync(path.join(ROOT, 'functions/sitemap.xml.ts'), 'utf8');
  if (/SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|rest\/v1/.test(sitemap)) {
    fail('functions/sitemap.xml.ts: must reach data through the API service binding, not with its own database credentials');
  }
}
requireText('supabase/migrations/20260825120000_security_inheritance_guardrails.sql', [
  'CREATE EVENT TRIGGER inherit_platform_table_security',
  'ENABLE ROW LEVEL SECURITY',
  'public.configure_platform_table_security',
]);
requireText('SECURITY.md', ['Security inheritance contract', 'npm run security:check']);

// ---------------------------------------------------------------------------
// HIMMIH Ads (ads.immitrip.com).
//
// The Ads session is a host-only, HttpOnly cookie — never a Domain=.immitrip.com cookie and
// never a token readable by script — and every state-changing Ads request is origin- and
// CSRF-checked. The gateway exposes only allowlisted database functions, and the service-role
// helper only its own short list. None of this may quietly regress.
// ---------------------------------------------------------------------------
requireText('worker/ads/session.ts', ['__Host-himmih_ads', 'salt: "himmih-ads"', 'aad: "himmih-ads-session-v1"']);
// The shared session mechanics (worker/sso/core.ts) carry the cookie attributes and the cipher.
requireText('worker/sso/core.ts', ['HttpOnly; Secure; SameSite=Strict', 'AES-GCM', '__Host-']);
requireText('worker/ads/api.ts', ['requireSameOriginWrite', 'csrfTokenValid', 'ADS_RPC_ALLOWLIST', 'ADS_SERVICE_RPCS']);
requireText('worker/ads/hosts.ts', ['surfaceForUrl', 'ADS_HOST = "ads.immitrip.com"']);
requireText('worker/index.ts', ['handleAdsRequest(request, url, env, adsDeps(env))']);
for (const relative of ['worker/ads/session.ts', 'worker/business/session.ts', 'worker/sso/core.ts']) {
  const sessionSource = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/Domain=/i.test(sessionSource.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''))) {
    fail(`${relative}: product session cookies must stay host-only (no Domain attribute)`);
  }
}
for (const relative of sourceFiles) {
  if (!/^(worker|functions)\//.test(relative) && relative !== 'server.ts') continue;
  if (fs.readFileSync(path.join(ROOT, relative), 'utf8').includes('Access-Control-Allow-Origin')) {
    fail(`${relative}: CORS is not granted on this platform; the Ads and HIMMIH frontends call their APIs same-origin`);
  }
}
// ---------------------------------------------------------------------------
// HIMMIH Business (business.immitrip.com) — the same invariants as Ads, with its own cookie,
// its own grants audience and its own RPC allowlist. It must never load social or Ads code.
// ---------------------------------------------------------------------------
requireText('worker/business/session.ts', ['__Host-himmih_business', 'salt: "himmih-business"', 'aad: "himmih-business-session-v1"']);
requireText('worker/business/api.ts', ['requireSameOriginWrite', 'csrfTokenValid', 'BUSINESS_RPC_ALLOWLIST', 'BUSINESS_SERVICE_RPCS', 'p_audience: "business"']);
requireText('worker/ads/hosts.ts', ['BUSINESS_HOST = "business.immitrip.com"']);
requireText('worker/index.ts', ['handleBusinessRequest(request, url, env, adsDeps(env))']);
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/business/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/from ['"][./]*(?:lib\/)?supabase['"]|@supabase\/supabase-js/.test(text)) {
    fail(`${relative}: HIMMIH Business must not hold Supabase tokens in the browser; call /api/biz through src/business/api.ts`);
  }
  if (/from ['"](?:\.\.\/)+(?:ads\/|App['"]|socialMain|components\/)/.test(text)) {
    fail(`${relative}: HIMMIH Business must not import HIMMIH social or Ads Manager code`);
  }
}
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/ads/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/from ['"][./]*(?:lib\/)?supabase['"]|@supabase\/supabase-js/.test(text)) {
    fail(`${relative}: HIMMIH Ads must not hold Supabase tokens in the browser; call /api/ads through src/ads/api.ts`);
  }
}

if (failures.length) {
  console.error('Security gate failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Security gate passed: ${sourceFiles.length} source files and all mandatory invariants checked.`);
