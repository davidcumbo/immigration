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
    return relative === 'src/components/JourneyShareModal.tsx' && expression.text === 'qrCodeUrl';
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
      if ((relative === 'worker/index.ts' || relative.startsWith('worker/realtime/')) && callee === 'request.json') {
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

// --- Scroll lock: ONE implementation. Fourteen dialogs each saving and restoring the body's
// inline overflow left the page frozen (clicks fine, no scrolling) until the app was reopened
// (2026-10-08): with two open, "previous" was the other one's `hidden`. Every surface holds a
// counted token from src/lib/scrollLock.ts instead; a raw write anywhere else is the bug coming back.
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/') || relative === 'src/lib/scrollLock.ts') continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/document\.(?:body|documentElement)\.style\.overflow\s*=/.test(text)) {
    fail(`${relative}: never write the document's overflow directly — hold the lock with useScrollLock/acquireScrollLock (src/lib/scrollLock.ts)`);
  }
  if (/setAttribute\(\s*['"]data-scroll-locked['"]/.test(text)) {
    fail(`${relative}: data-scroll-locked is written by src/lib/scrollLock.ts only`);
  }
}
requireText('src/lib/scrollLock.ts', ['data-scroll-locked', 'export function releaseOrphanScrollLocks', 'export function installScrollLockGuard', 'export function useScrollLock']);
requireText('src/components/RouteScrollRestoration.tsx', ['releaseOrphanScrollLocks()']);
requireText('src/socialMain.tsx', ['installScrollLockGuard(']);
requireText('src/index.css', ['html[data-scroll-locked]', 'body[data-scroll-locked]']);

// --- Media uploads: compression on the device, and the server-side profile that enforces it.
//
// These exist because the catalogue once held 70 MB videos and 12-megapixel avatars served
// exactly as uploaded. Two halves, and the gate insists on both:
//
//   1. the BROWSER compresses every image and video before sending it, and
//   2. the WORKER measures the bytes that arrive and stores only what fits the profile —
//      re-encoding or refusing the rest, whatever the client did.
//
// Half 1 is a courtesy and half 2 is the control, so removing either is caught here rather
// than discovered in production. A new upload path must go through the same modules; see
// "Media Uploads" in AGENTS.md.
function requireCount(relative, needle, minimum, why) {
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  const count = text.split(needle).length - 1;
  if (count < minimum) {
    fail(`${relative}: expected at least ${minimum} use(s) of \`${needle}\`, found ${count} — ${why}`);
  }
}

// The server-side profiles themselves.
requireText('worker/shorts.ts', [
  'export function checkDeliveryProfile', 'MAX_AVERAGE_BITRATE', "'delivery_fragmented'", "'delivery_not_faststart'",
]);
requireText('worker/imageProfile.ts', [
  'export function measureImage', 'export function judgeImage', 'export async function normalizeImage',
  'MAX_INPUT_BYTES', 'MAX_PIXELS',
]);
// Every route that accepts video applies the delivery profile to the measured object:
// Shorts, video stories, and the generic upload route (import + three call sites).
requireCount('worker/index.ts', 'checkDeliveryProfile(', 3,
  'every video upload route (Shorts, stories, /api/upload) must apply the delivery profile');
// The generic upload route measures every image and never stores an unmeasured one.
requireText('worker/index.ts', [
  'measureImage(bytes)', 'judgeImage(measured, bytes.byteLength, profile)', 'normalizeImage(env.IMAGES, bytes, profile)',
  'IMAGE_HARD_LIMITS.MAX_INPUT_BYTES',
]);
// The binding the server-side re-encode depends on. Without it out-of-profile images are
// refused (fail closed), which is safe but breaks uploads from stale clients — so losing it
// should be a decision, not an accident.
requireText('wrangler.worker.jsonc', ['"images": { "binding": "IMAGES" }']);

// HIMMIH Ads creatives (ads.immitrip.com): the image route applies the same image profile, and
// the video route the same delivery profile, to the bytes that arrived — with the uploader's MP4
// metadata taken out — and the Manager compresses both before it sends them.
requireText('worker/ads/api.ts', [
  'judgeImage(measureImage(original), original.byteLength, IMAGE_PROFILES.standard)',
  'normalizeImage(env.IMAGES, original, IMAGE_PROFILES.standard)',
  'await probeMp4(', 'checkDeliveryProfile(probed.media, bytes.byteLength)', 'stripMp4Metadata(bytes)',
  'checkAdVideoShape(',
]);
requireText('src/ads/api.ts', ['prepareImageForUpload(', 'prepareVideoForDelivery(']);

// The browser side: one choke point for /api/upload, and compression inside it.
requireText('src/lib/storage.ts', ['export async function prepareUpload', 'prepareImageForUpload(', 'prepareVideoForDelivery']);
requireCount('src/lib/storage.ts', 'await prepareUpload(', 2,
  'both uploadToR2 and uploadToSupabaseStorage must compress before uploading');
requireText('src/components/shorts/ShortComposer.tsx', ['prepareShortForUpload(']);
requireText('src/lib/storyVideoUpload.ts', ['prepareVideoForDelivery(']);

// Watching a video must not cost a database query per video. Token minting reads the
// shared, cached playback facts (worker/cache/playback.ts) for both Shorts and stories, and
// public media is served through the edge cache. Removing either puts the per-viewer load
// straight back on Postgres and R2.
requireCount('worker/index.ts', 'await loadPlaybackFacts(env, ids, {', 2,
  'Shorts and story token minting must both go through the cached playback facts');
requireText('worker/index.ts', ['MEDIA_EDGE_CACHE_SECONDS', 'edge.match(']);
// A deleted image must stop being served. The CDN keeps public media for a day, not for the
// year the browser is granted — without this header a removed object lingers at the edge.
requireCount('worker/index.ts', 'headers.set("Cloudflare-CDN-Cache-Control", MEDIA_CDN_CACHE_CONTROL)', 2,
  'serveMedia must bound the CDN lifetime of public media on both a fresh response and a cache hit');
requireText('worker/index.ts', ['await purgeMediaFromCdn(key, env)']);
requireText('worker/cache/playback.ts', ['export function isPlaybackFact', 'TTL.PLAYBACK_FACT_NEGATIVE']);

// Nothing else may talk to the upload routes directly: a second caller would be a second
// place that has to remember to compress, and would not.
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (relative !== 'src/lib/storage.ts' && /['"`]\/api\/upload['"`]/.test(text)) {
    fail(`${relative}: /api/upload may only be called from src/lib/storage.ts (uploadToR2), which compresses first`);
  }
  if (relative !== 'src/lib/storage.ts' && /\.storage\s*\.from\([^)]*\)\s*\.upload\(/.test(text)
      && !relative.endsWith('ComplianceGate.tsx')) {
    fail(`${relative}: direct Supabase Storage uploads must go through uploadToSupabaseStorage, which compresses first`);
  }
  if (relative !== 'src/lib/resumableUpload.ts' && /\/upload\/(?:init|part|complete)/.test(text)) {
    fail(`${relative}: the resumable video upload routes may only be driven by src/lib/resumableUpload.ts`);
  }
}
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

// ---------------------------------------------------------------------------
// Rules the database enforces, and the two ways the browser used to step around them
// (architecture audit, 2026-10-05).
//
// Bookings: the hours already taken must come from booking_taken_slots(). Read from the
// table, RLS shows a customer only their own rows, so a taken hour looks free.
// Relationships: another person's contacts come only from dating_matches(), after mutual
// interest. Reading participants or received interests from the tables is what put every
// participant's WhatsApp and Instagram in every browser.
// The database refuses both on its own; this keeps the screens from drifting back.
// ---------------------------------------------------------------------------
requireText('src/lib/bookings.ts', ["rpc('booking_taken_slots'"]);
requireText('src/components/BookingModal.tsx', ['fetchTakenSlots(', 'bookingErrorMessageKey(']);
requireText('src/pages/RelationshipsPage.tsx', ["rpc('dating_discover')", "rpc('dating_matches')"]);
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/\.from\(['"]bookings['"]\)\s*\.select\(['"]booking_time['"]\)/.test(text)) {
    fail(`${relative}: taken booking hours must come from fetchTakenSlots (src/lib/bookings.ts), not from the bookings table`);
  }
  if (/\.eq\(['"]participating['"],\s*true\)/.test(text)) {
    fail(`${relative}: discovery must come from dating_discover(), not from a select over dating_profiles`);
  }
  if (/\.from\(['"]dating_likes['"]\)[\s\S]{0,200}?\.eq\(['"]liked_id['"]/.test(text)) {
    fail(`${relative}: an interest received is not readable; connections come from dating_matches()`);
  }
  // A provider API key is a secret of the person who pasted it. The browser's storage is
  // shared by every account that signs in on the device, and survives sign-out.
  if (/(?:local|session)Storage\.(?:setItem|getItem)\(\s*['"][A-Z_]*API_KEY['"]/.test(text)) {
    fail(`${relative}: an API key must not be kept in browser storage; AI calls go through the Worker`);
  }
}
requireText('src/lib/userCache.ts', ["RETIRED_SECRET_KEYS = ['GEMINI_API_KEY']", 'forgetRetiredSecrets();']);
requireText('src/lib/AuthContext.tsx', ['forgetRetiredSecrets();']);

// ---------------------------------------------------------------------------
// The request log: one payload-free line per API request.
//
// Cloudflare's automatic invocation logs stay OFF because a URL on this platform can carry a
// signed token (playback, private media) or a search term. The explicit line that replaces
// them must therefore never see the query string, a header other than Cloudflare's ray id, a
// body, or the raw path — only the bounded route label.
// ---------------------------------------------------------------------------
requireText('wrangler.worker.jsonc', ['"invocation_logs": false']);
requireText('worker/index.ts', ['observeRequest(request, () => handlers.fetch(request, env, ctx))']);
requireText('worker/requestLog.ts', ['route: routeLabel(input.pathname)', 'KNOWN_METHODS.has(input.method)']);
{
  const text = fs.readFileSync(path.join(ROOT, 'worker/requestLog.ts'), 'utf8');
  if (/\.search\b|searchParams|\.href\b|\.text\(\)|\.json\(\)|\.formData\(\)|Authorization|CF-Connecting-IP/i.test(text)) {
    fail('worker/requestLog.ts: the request log must not read a query string, a body, credentials or an IP address');
  }
  const headerReads = text.match(/headers\.get\([^)]*\)/g) ?? [];
  if (headerReads.length !== 1 || headerReads[0] !== 'headers.get("cf-ray")') {
    fail('worker/requestLog.ts: the only request header the log may read is cf-ray');
  }
}
// The request metrics (Analytics Engine) follow the same rule as the log: the bounded route
// label only, never a query string, a header, a body, a credential or an address.
requireText('worker/platform/metrics.ts', ['const route = routeLabel(pathname);']);
{
  const text = fs.readFileSync(path.join(ROOT, 'worker/platform/metrics.ts'), 'utf8');
  if (/\.search\b|searchParams|\.href\b|headers\.get|\.text\(\)|\.json\(\)|\.formData\(\)|Authorization|CF-Connecting-IP/i.test(text)) {
    fail('worker/platform/metrics.ts: request metrics must not read a query string, a header, a body, credentials or an IP address');
  }
}
// Engagement telemetry in Analytics Engine never carries who watched: the data point builder
// must not mention the account id field of the queued message.
{
  const text = fs.readFileSync(path.join(ROOT, 'worker/events/shortsEngagement.ts'), 'utf8');
  const builder = text.slice(text.indexOf('export function engagementDataPoints'));
  if (!builder || /\buid\b|user_?id|userId/.test(builder)) {
    fail('worker/events/shortsEngagement.ts: engagementDataPoints must not write an account id to Analytics Engine');
  }
}
// The database → edge webhook authenticates by HMAC signature with a replay window, never by
// origin, user agent or a user session; it does not exist until its secret is configured; and
// the trigger that signs reads its secret from Vault — a migration must never carry one.
requireText('worker/events/dbEvents.ts', [
  'verifyDbEventSignature(secret, request.headers.get(\'X-Himmih-Signature\'), body, nowSeconds)',
  'DB_EVENT_MAX_SKEW_SECONDS',
  "if (!secret || secret.length < DB_EVENT_MIN_SECRET_LENGTH) return deps.json({ error: 'Not found.' }, 404);",
]);
requireText('supabase/migrations/20261007121000_feed_db_events.sql', [
  "from vault.decrypted_secrets where name = 'feed_webhook_secret'",
  'exception when others then',
]);
{
  const text = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261007121000_feed_db_events.sql'), 'utf8');
  if (/[0-9a-f]{48,}/i.test(text)) fail('supabase/migrations/20261007121000_feed_db_events.sql: a migration must not contain a secret');
  if (!/^\s*revoke all on function public\.feed_notify_edge\(\) from public, anon, authenticated;/m.test(text)) {
    fail('supabase/migrations/20261007121000_feed_db_events.sql: the trigger function must not be executable by clients');
  }
}
// The route is exempt from bot defence by path (pg_net is not a browser) — only because the
// signature check above is what authenticates it. Keep the two in step.
requireText('worker/botDefense.ts', ['if (pathname === "/api/internal/db-event") return true;']);

// ---------------------------------------------------------------------------
// The chat hub (worker/realtime/).
//
// The Durable Objects hold sockets and durable heads and NOTHING that could reach the database:
// no Supabase import, URL or credential. The socket is opened only through a ticket the main
// Worker signed with a dedicated secret (never SIGNING_SECRET), carried in the subprotocol list
// (never the URL), and the object is derived from that ticket, never from a client-named id.
// Sockets are accepted with the Hibernation API only.
// ---------------------------------------------------------------------------
{
  for (const file of ['worker/realtime/shard.ts', 'worker/realtime/coordinator.ts']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (/@supabase|SUPABASE_URL|SERVICE_ROLE|rest\/v1|supabaseRpc/.test(text)) {
      fail(`${file}: a chat hub object must never reach the database or hold a database credential`);
    }
    if (/\.accept\(\)/.test(text)) fail(`${file}: sockets must be accepted with acceptWebSocket (hibernation), never .accept()`);
  }
  requireText('worker/realtime/shard.ts', ['this.state.acceptWebSocket(server, tags)', "setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))"]);
  const connect = fs.readFileSync(path.join(ROOT, 'worker/realtime/index.ts'), 'utf8');
  if (!/verifyTicket\(ticket, ticketSecrets\(env\)/.test(connect) || !/parseSubprotocols\(request\.headers\.get\('Sec-WebSocket-Protocol'\)\)/.test(connect)) {
    fail('worker/realtime/index.ts: the upgrade must verify a ticket taken from Sec-WebSocket-Protocol');
  }
  if (/searchParams\.get\(['"]ticket['"]\)/.test(connect)) fail('worker/realtime/index.ts: a ticket must never be read from the URL');
  if (!/shardObjectName\(claims\.ch, claims\.s\)/.test(connect)) fail('worker/realtime/index.ts: the object must be derived from the verified ticket');
  for (const file of ['worker/realtime/ticket.ts', 'worker/realtime/api.ts', 'worker/realtime/index.ts']) {
    if (/SIGNING_SECRET/.test(fs.readFileSync(path.join(ROOT, file), 'utf8'))) fail(`${file}: chat tickets must not reuse SIGNING_SECRET`);
  }
  requireText('wrangler.realtime.jsonc', ['"workers_dev": false', '"CHAT_HUB_TICKET_SECRET"', '"new_sqlite_classes": ["ChatShard", "ChatCoordinator"]']);
  for (const relative of sourceFiles) {
    if (relative.startsWith('src/') && /CHAT_HUB_TICKET_SECRET/.test(fs.readFileSync(path.join(ROOT, relative), 'utf8'))) {
      fail(`${relative}: the chat ticket secret must never be referenced in the browser bundle`);
    }
  }
  // Both CSP copies name the same-site wss origins (additive) — a silent fallback must not mask a miss.
  for (const file of ['worker/index.ts', 'public/_headers']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (!/wss:\/\/immitrip\.com wss:\/\/www\.immitrip\.com wss:\/\/immi7\.pages\.dev/.test(text)) fail(`${file}: connect-src must name the chat hub's wss origins`);
  }
}

if (failures.length) {
  console.error('Security gate failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Security gate passed: ${sourceFiles.length} source files and all mandatory invariants checked.`);
