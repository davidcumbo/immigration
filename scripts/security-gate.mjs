import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { staffConsoleFailures } from './console-isolation.mjs';
import { parseJsonc, stripJsonComments } from './jsonc.mjs';
import { supabaseHttpEndpointFailures } from './supabase-http-endpoint.mjs';

const ROOT = process.cwd();
const failures = [];
const sourceFiles = [];

// True when this file is the script being run (`node scripts/security-gate.mjs`), false when it
// is imported for its exported rule functions (scripts/security-gate-edge-db.test.mjs). Compared
// as resolved paths, case-insensitively on Windows — a `file://` string comparison is silently
// false there, which would make the gate never report.
const IS_ENTRY_POINT = Boolean(process.argv[1]) && (() => {
  const script = path.resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? script.toLowerCase() === self.toLowerCase() : script === self;
})();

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
  ['src/components/PostCard.tsx', ['sanitizeHtmlWithPublicIds', '__html: processedContent']],
  ['src/components/PostCoverView.tsx', ['__html: sanitizeHtml(contentHtml)']],
  ['src/components/PostSlideView.tsx', ['sanitizeHtml(slide.content', '__html: html']],
]);

const safeHrefFunctions = new Set([
  'safeExternalHref',
  'safeContactHref',
  'messagingNumberHref',
  'socialHandleHref',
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
    return false;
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
      if (callee === 'window.open' && relative !== 'src/lib/openSafeExternalUrl.ts') {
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
requireText('src/lib/safeUrl.ts', ['safeExternalHref']);
// The one window.open of the app (split from safeUrl.ts so the validators carry no DOM name and the
// Worker imports them): it validates with safeExternalHref and opens without opener or referrer.
requireText('src/lib/openSafeExternalUrl.ts', ["from './safeUrl'", 'safeExternalHref(value)', "'noopener,noreferrer'"]);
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

// Server-side Supabase Data API requests use the project primary while Read Replicas are paused.
{
  for (const failure of supabaseHttpEndpointFailures(ROOT)) fail(failure);
  requireText('worker/supabaseRpc.ts', ['REPLICA_SAFE_READ_RPCS', 'shouldUseReplicaGet', 'buildRpcRequest']);
  requireText('docs/runbooks/read-replicas.md', [
    'https://aqntoiismiwfjnknjhyk.supabase.co',
    'does not change Hyperdrive',
    'VITE_SUPABASE_URL',
  ]);
  requireText('scripts/supabase-read-replicas.mjs', ['LOAD_BALANCER_URL', 'read-replicas']);
}

// HIMMIH Ads creatives (ads.immitrip.com): the image route applies the same image profile, and
// the video route the same delivery profile, to the bytes that arrived — with the uploader's MP4
// metadata taken out — and the Manager compresses both before it sends them.
requireText('worker/ads/api.ts', [
  'judgeImage(measureImage(original), original.byteLength, IMAGE_PROFILES.standard)',
  'normalizeImage(env.IMAGES, original, IMAGE_PROFILES.standard)',
  'await probeMp4(', 'checkDeliveryProfile(probed.media, bytes.byteLength)', 'stripMp4Metadata(bytes)',
  'checkAdVideoShape(',
  // Every video creative must name a thumbnail (poster) already uploaded as an image asset.
  'poster_asset_id',
  'A thumbnail is required for every video ad.',
]);
requireText('src/ads/api.ts', [
  'prepareImageForUpload(',
  'prepareVideoForDelivery(',
  // Same Shorts helpers: compress to the delivery profile, then always capture a thumbnail.
  'capturePosterFrame(',
  "VideoPreparationError('noThumbnail')",
  'poster_asset_id',
]);

// HIMMIH Business pictures — product photos, HIMMIH Partners offer images and an organization's logo
// and cover — go through one measured store: profile judged on the bytes, re-encoded or refused, never
// the oversized original, and counted against the member's daily upload budget.
requireText('worker/business/api.ts', [
  'judgeImage(measured, bytes.byteLength, profile)', 'normalizeImage(env.IMAGES, bytes, profile)',
  'IMAGE_HARD_LIMITS.MAX_INPUT_BYTES', '"business-upload-bytes"',
  'permission: "business_market_can_upload", prefix: "market-listings"',
  'permission: "business_org_can_brand", prefix: "org-branding"',
  'permission: "business_partner_can_upload", prefix: "partner-offers"',
  'permission: "business_ads_can_upload_creative"',
  'inspectAdImage(bytes)',
  'ads_register_media_asset',
]);
// That store is the only place the Business gateway writes to the bucket: a second `MEDIA.put` is a
// route that skipped the measurement (the partner offer image route once stored the raw upload).
// Counted over every Business Worker module, and the one write must store the measured bytes.
{
  const bucketWrites = [];
  for (const relative of sourceFiles.filter((file) => file.startsWith('worker/business/'))) {
    const count = fs.readFileSync(path.join(ROOT, relative), 'utf8').split(/\bMEDIA\s*[!?]?\s*\.\s*put\s*\(/).length - 1;
    for (let i = 0; i < count; i++) bucketWrites.push(relative);
  }
  if (bucketWrites.length !== 1 || bucketWrites[0] !== 'worker/business/api.ts') {
    fail(`worker/business: expected exactly one MEDIA.put (inside storeMeasuredImage in api.ts), found ${bucketWrites.length}${bucketWrites.length ? ` (${bucketWrites.join(', ')})` : ''} — every Business picture must be measured before it is stored`);
  }
  requireText('worker/business/api.ts', ['await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: stored.contentType } });']);
}
requireCount('src/business/api.ts', "prepareImageForUpload(file, file.name || '", 4,
  'Business product photos, partner offer images, organization pictures and Panfilo Ads creatives must be compressed before they are sent');

// Bank-transfer selfies (worker/transferEvidence.ts, shared by the three gateways): the same profile judged on the
// bytes, re-encoded or refused, stored privately; recorded by the Worker alone; compressed on the device first.
requireText('worker/transferEvidence.ts', [
  'judgeImage(measured, bytes.byteLength, profile)', 'normalizeImage(env.IMAGES, bytes, profile)', 'IMAGE_HARD_LIMITS.MAX_INPUT_BYTES',
  'private/${TRANSFER_EVIDENCE_FOLDER}/${userId.toLowerCase()}/', 'if (key && definite) await env.MEDIA!.delete(key)', 'TRANSFER_REFERENCE_MAX_LENGTH',
]);
for (const gateway of ['worker/index.ts', 'worker/ads/api.ts', 'worker/business/api.ts']) {
  requireText(gateway, ['await recordTransferEvidence({', 'TRANSFER_EVIDENCE_BODY_MAX_BYTES']);
}
requireText('src/lib/transferEvidenceCapture.ts', ["prepareImageForUpload(shot, 'selfie.jpg', 'standard')", "openFrontCamera('transfer-evidence')"]);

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

// Token-gated video is reachable only through its token route. /media refuses every Short key
// (video, renditions, posters, quarantine) and a video story's bytes and quarantine, before the
// edge cache or R2 is read — a Short's bytes used to be served there to anyone naming the key.
requireText('worker/index.ts', [
  'const MEDIA_ROUTE_REFUSED_PREFIXES = [PRIVATE_PREFIX, "shorts/", "stories/video/", "stories/temp/"] as const;',
  'if (!isPublicMediaKey(key)) return new Response("Not found", { status: 404 });',
]);
// A poster frame is measured like every image upload, on both poster routes.
requireCount('worker/index.ts', 'const poster = judgePosterImage(bytes);', 2,
  'the Short and story poster routes must both measure the frame against the image profile');
requireText('worker/shorts.ts', ['judgeImage(measured, bytes.byteLength, IMAGE_PROFILES.standard)']);
// The MP4 probe answers a malformed box tree with a refusal (so the routes delete and abort),
// and never reads a fragment header larger than a real one.
requireText('worker/shorts.ts', ['withinBounds(() => parseMoovBoxes(', 'if (header.size > MAX_MOOF_BYTES) return null;']);
// The per-viewer Shorts visibility lookups are charged to the viewer's own budget, and a repeated
// id in one request is looked up (and charged) once.
requireText('worker/index.ts', [
  'allowRateLimit(userId, "shorts-token-lookup", 3600, SHORTS_TOKEN_LOOKUP_MAX, env, undecided.length)',
  'Array.from(new Set(body.short_ids.filter(isShortId))).slice(0, SHORTS_MAX_TOKEN_IDS)',
]);
// Staff-held transfer evidence is not deletable through the member's own delete route.
requireText('worker/index.ts', ['if (key.startsWith(TRANSFER_EVIDENCE_KEY_PREFIX)) return json({ error: "Forbidden." }, 403);']);
// The shared, cached read routes each carry a per-account limit before the cache is read: every
// miss queues on the one shared-read Durable Object, and the key is the caller's choice.
requireCount('worker/index.ts', 'await allowSharedRead(userId, SHARED_READ_LIMITS.', 4,
  'the feed page, story comments, profile view and business suggestions routes must each be limited per account');

// Every request body the main Worker reads is read through a cap (readBoundedBody /
// readBoundedJson / readMediaBody). A Content-Length check only sees a DECLARED length; a chunked
// body declares none, and request.arrayBuffer() would buffer whatever arrives.
{
  const code = fs.readFileSync(path.join(ROOT, 'worker/index.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const unbounded = code.match(/\b(?:request|req)\.(?:json|text|arrayBuffer|formData|blob)\s*\(/g);
  if (unbounded) {
    fail(`worker/index.ts: ${unbounded.length} unbounded request body read(s) (${[...new Set(unbounded)].join(', ')}) — use readBoundedBody, readBoundedJson or readMediaBody with the route's cap`);
  }
}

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
requireText('worker/index.ts', ['handleAdsRequest(request, url, env, adsDeps(env, ctx))']);
for (const relative of ['worker/ads/session.ts', 'worker/business/session.ts', 'worker/sso/core.ts']) {
  const sessionSource = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/Domain=/i.test(sessionSource.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''))) {
    fail(`${relative}: product session cookies must stay host-only (no Domain attribute)`);
  }
}
// CORS is granted to the native app alone (docs/mobile-app.md), and only by worker/appCors.ts — a
// reviewed module whose invariants are checked right after. Everywhere else the header is forbidden:
// the Ads and HIMMIH frontends call their APIs same-origin.
const APP_CORS_MODULE = 'worker/appCors.ts';
const APP_CORS_ORIGINS = ['capacitor://app.immitrip.com', 'https://app.immitrip.com'];
for (const relative of sourceFiles) {
  if (!/^(worker|functions)\//.test(relative) && relative !== 'server.ts') continue;
  if (relative === APP_CORS_MODULE) continue;
  if (fs.readFileSync(path.join(ROOT, relative), 'utf8').includes('Access-Control-Allow-Origin')) {
    fail(`${relative}: CORS is granted only to the native app, in ${APP_CORS_MODULE}; the Ads and HIMMIH frontends call their APIs same-origin`);
  }
}
{
  const appCorsSource = fs.existsSync(path.join(ROOT, APP_CORS_MODULE)) ? fs.readFileSync(path.join(ROOT, APP_CORS_MODULE), 'utf8') : null;
  if (appCorsSource === null) {
    fail(`${APP_CORS_MODULE}: missing`);
  } else {
    const code = appCorsSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    if (/Allow-Credentials/i.test(code)) fail(`${APP_CORS_MODULE}: must never grant credentials to a cross-origin caller`);
    if (/['"`]\*['"`]/.test(code)) fail(`${APP_CORS_MODULE}: the allowed origin is never "*"`);
    for (const origin of APP_CORS_ORIGINS) {
      if (!code.includes(`'${origin}'`)) fail(`${APP_CORS_MODULE}: must name the app origin ${origin}`);
    }
    for (const match of code.matchAll(/['"]((?:capacitor|https?):\/\/[^'"]*)['"]/g)) {
      if (!APP_CORS_ORIGINS.includes(match[1])) fail(`${APP_CORS_MODULE}: ${match[1]} is not the native app's origin`);
    }
    for (const prefix of ['/api/ads', '/api/biz']) {
      if (!code.includes(`'${prefix}'`)) fail(`${APP_CORS_MODULE}: the ${prefix} cookie session must be excluded`);
    }
    if (!code.includes("headers.has('Set-Cookie')")) fail(`${APP_CORS_MODULE}: a response that sets a cookie must never carry the header`);
    if (!/request\.headers\.get\('Origin'\)/.test(code)) fail(`${APP_CORS_MODULE}: the origin must be read from the request's Origin header, exactly`);
  }
}
// ---------------------------------------------------------------------------
// HIMMIH Business (business.immitrip.com) — the same invariants as Ads, with its own cookie,
// its own grants audience and its own RPC allowlist. It must never load social or Ads code.
// ---------------------------------------------------------------------------
requireText('worker/business/session.ts', ['__Host-himmih_business', 'salt: "himmih-business"', 'aad: "himmih-business-session-v1"']);
requireText('worker/business/api.ts', ['requireSameOriginWrite', 'csrfTokenValid', 'BUSINESS_RPC_ALLOWLIST', 'BUSINESS_SERVICE_RPCS', 'p_audience: "business"']);
requireText('worker/ads/hosts.ts', ['BUSINESS_HOST = "business.immitrip.com"']);
// The Business gateway gets exactly the reviewed Ads helper set, plus — for Panfilo.ai for business —
// the journey model chain and the member's own business object (businessDeps). Never a service-role
// client, a service key or anything else: the gateway's database calls stay the member's own.
requireText('worker/index.ts', ['handleBusinessRequest(request, url, env, businessDeps(env, ctx))', '    ...adsDeps(env, ctx),\n    panfilo: {']);
{
  const index = fs.readFileSync(path.join(ROOT, 'worker/index.ts'), 'utf8');
  const start = index.indexOf('function businessDeps(env: Env, ctx: ExecutionContext): BusinessDeps {');
  const end = start >= 0 ? index.indexOf('\n}\n', start) : -1;
  const body = start >= 0 && end > start ? index.slice(start, end) : '';
  if (!body) fail('worker/index.ts: businessDeps() must exist and hand the Business gateway its helpers');
  for (const forbidden of ['SERVICE_ROLE', 'callServiceRoleRpc', 'serviceRpc', 'callUserRpc', 'env.STRIPE', 'env.MEDIA']) {
    if (body.includes(forbidden)) fail(`worker/index.ts: businessDeps() must not hand the Business gateway ${forbidden}`);
  }
  if ((body.match(/^\s{4}[a-zA-Z]+: /gm) ?? []).some((line) => !/^\s{4}panfilo: /.test(line))) {
    fail('worker/index.ts: businessDeps() may add only `panfilo` to the Ads helper set');
  }
}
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
// Bookings: availability is read only through the Worker's slots route, which the shared cache
// answers, so no screen asks the database for slots; bookings are written only through the
// booking_* RPCs. Read from the table, RLS shows a customer only their own rows, and a direct
// insert skips every rule the database enforces. booking_slots_shared is service-role only.
// Relationships: another person's contacts come only from dating_matches(), after mutual
// interest. Reading participants or received interests from the tables is what put every
// participant's messaging number and social handle in every browser.
// The database refuses both on its own; this keeps the screens from drifting back.
// ---------------------------------------------------------------------------
requireText('src/lib/bookings.ts', ["const BOOKING_SLOTS_PATH = '/api/bookings/slots'", '${BOOKING_SLOTS_PATH}?${query.toString()}', "rpc('booking_create'"]);
requireText('src/components/BookingModal.tsx', ['fetchSlots(', 'bookingErrorMessageKey(']);
requireText('src/pages/RelationshipsPage.tsx', ["rpc('dating_discover')", "rpc('dating_matches')"]);
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/\.from\(['"]bookings['"]\)\s*\.select\(['"]booking_time['"]\)/.test(text)) {
    fail(`${relative}: taken booking hours must come from fetchSlots (src/lib/bookings.ts), not from the bookings table`);
  }
  if (/\.from\(['"]bookings['"]\)[\s\S]{0,200}?\.(insert|update|upsert|delete)\(/.test(text)) {
    fail(`${relative}: bookings are written only through the booking_* RPCs (src/lib/bookings.ts), never from a table write`);
  }
  if (/rpc\(['"]booking_slots_shared['"]/.test(text)) {
    fail(`${relative}: booking_slots_shared is service-role only; a screen reads slots from /api/bookings/slots`);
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
// A moderation decision (the note, who decided, when) is staff data. It lives in
// post_moderation, which RLS shows to the post's author and the admins only (20261015190000).
// The Worker strips its fields from every post row a shared cache entry carries — read from a
// tier or loaded — before serving or storing it, whatever SQL is live.
requireText('worker/cache/sharedPostRow.ts', ["['moderation_note', 'moderated_by', 'moderated_at']", 'export function withoutStaffFields<']);
requireText('worker/cache/cache.ts', ['const value = strip(cached);', 'const fresh = strip(await load());']);
requireText('worker/cache/feed.ts', ['strip: withoutStaffPostFields,', 'stripEach(payload.posts, withoutStaffFields)']);
requireText('worker/cache/profileView.ts', [
  'strip: withoutStaffPostFields,',
  'stripEach(payload.posts, withoutStaffFields)',
  'stripEach(payload.reposts, repostWithoutStaffFields)',
]);
requireText('worker/feed/leaves.ts', ['const card = withoutStaffFields(hit);', 'const card = withoutStaffFields(row);']);
// Screens embed the note through one select, and a post card shows it only while pending or rejected.
requireText('src/lib/postModeration.ts', [
  "export const POST_MODERATION_SELECT = 'moderation:post_moderation!post_moderation_post_id_fkey(note)';",
  'export function pendingModerationNote(',
]);

// ---------------------------------------------------------------------------
// Modo PANFILO.ai (phases 2–3): a member's requests for quotes are written only through the
// Worker's consequential tools (a signed card the member confirms) and read through ONE RPC in
// ONE module; the request and tracker components never talk to the database themselves.
// ---------------------------------------------------------------------------
requireText('src/lib/panfiloRequests.ts', ["rpc('panfilo_requests_mine'"]);
for (const relative of sourceFiles) {
  if (!relative.startsWith('src/components/panfilo/')) continue;
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  if (/supabase\.(from|rpc)\(/.test(text)) {
    fail(`${relative}: a Panfilo component reads through src/lib/panfiloRequests.ts, never the database`);
  }
}
// What a specialist writes (a note, a name) is data the model never reads: quotes reach the model
// only through forModel, and the tool's notes are never carried forward between turns.
requireText('worker/ai/toolTurn.ts', [
  'const NOTE_RAN_ONLY = new Set(["get_user_profile", "get_profile_visits", "get_relocation_plan", "get_dashboard_summary", "get_budget_summary", "get_quote_requests", "get_talent_profile", "get_open_job", "list_cv_types", "suggest_cv_type"]);',
  'tool?.forModel ? tool.forModel(outcome.result) : outcome.result',
]);
requireText('worker/ai/tools/registry.ts', [
  'name: "request_specialist_quotes"', 'name: "withdraw_quote_request"', 'name: "accept_specialist_quote"', 'name: "ask_quote_adjustment"', 'forModel(result',
]);
{
  // Every write tool is consequential: a signed card the member confirms, re-read at confirmation.
  const text = fs.readFileSync(path.join(ROOT, 'worker/ai/tools/registry.ts'), 'utf8');
  const writes = (text.match(/kind: "write"/g) ?? []).length;
  const consequential = (text.match(/kind: "write",\s*\n\s*consequential: true/g) ?? []).length;
  if (writes === 0 || writes !== consequential) {
    fail(`worker/ai/tools/registry.ts: every write tool must be consequential (${consequential} of ${writes} are)`);
  }
}
requireCount('supabase/migrations/20261030100000_panfilo_negotiation.sql', 'enable row level security;', 5, 'every Panfilo table is closed');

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

// ---------------------------------------------------------------------------
// Video mentoring (worker/mentoring/, docs/runbooks/mentoring-video.md).
//
// A RealtimeKit participant token is a seat in somebody's private call for about a hundred days.
// It is minted by the Worker, sealed (AES-GCM) before it is stored, opened only on the request that
// hands it to the party it was minted for, and never written to a log. The provider's admin token
// and the seal key are Worker secrets that the browser bundle must not even name. The service-role
// key reaches the database only through a short allowlist of lease functions, and the browser needs
// the provider's hosts in BOTH copies of the policy — a silent fallback must not mask a miss.
// ---------------------------------------------------------------------------
{
  for (const file of ['worker/index.ts', 'public/_headers']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // The SDK's room socket is wss://api.realtime.cloudflare.com/ws (2.0.3): Chromium does not let
    // https://api… cover it, and without it the call never joins ("Connection lost", Join disabled —
    // measured 2026-10-17 with the real SDK under this policy). socket-edge is the provider's
    // alternative socket host.
    for (const host of ['wss://api.realtime.cloudflare.com', 'wss://socket-edge.realtime.cloudflare.com']) {
      if (!text.includes(host)) fail(`${file}: connect-src must name the RealtimeKit socket ${host}`);
    }
  }
  for (const relative of sourceFiles) {
    if (relative.startsWith('src/') && /REALTIMEKIT_API_TOKEN|MENTORING_TOKEN_KEY/.test(fs.readFileSync(path.join(ROOT, relative), 'utf8'))) {
      fail(`${relative}: the RealtimeKit admin token and the mentoring seal key are Worker secrets and must never be referenced in the browser bundle`);
    }
  }
  // A console line that names a token variable is a token in the logs, whatever the message says.
  for (const relative of sourceFiles) {
    if (!relative.startsWith('worker/mentoring/')) continue;
    const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    if (/console\.(?:log|error|warn|info|debug)\([^;]*\b(?:token|authToken|tokenSealed|token_sealed|sealed)\b/.test(text)) {
      fail(`${relative}: a console call must never carry a token (participant tokens are logged by nobody)`);
    }
  }
  requireText('worker/mentoring/api.ts', [
    'export const MENTORING_SERVICE_RPCS = new Set([', 'export async function mentoringServiceRpc', 'if (!MENTORING_SERVICE_RPCS.has(fn)) throw',
    "'Cache-Control': 'no-store'",
    // The on-demand mint spends provider calls and a billed seat: the account is confirmed with
    // Auth first, like every other spending route, and the lock's wording is the platform's one.
    'await deps.getUserIdFresh(token)',
    'deps.complianceMessage',
  ]);
  // A second copy of the compliance wording drifts; the message is injected from worker/index.ts.
  if (fs.readFileSync(path.join(ROOT, 'worker/mentoring/api.ts'), 'utf8').includes('Conta bloqueada')) {
    fail('worker/mentoring/api.ts: the compliance-lock message is COMPLIANCE_LOCK_MESSAGE in worker/index.ts, injected as deps.complianceMessage — never a second copy');
  }
  requireText('worker/mentoring/seal.ts', ["name: 'AES-GCM'", 'additionalData']);
  // A seal key that is not 32 bytes of base64 keeps the feature off, rather than failing at the first seal.
  requireText('worker/mentoring/config.ts', ['isSealKey(env.MENTORING_TOKEN_KEY)']);
  requireText('worker/index.ts', [
    'handleMentoringJoin(request, env, mentoringDeps(env, ctx))',
    'hasPendingCompliance: (token) => hasPendingCompliance(token, env)',
    'getUserIdFresh: (token) => getUserIdFresh(token, env)',
    'complianceMessage: COMPLIANCE_LOCK_MESSAGE',
  ]);
  const mentoringWrangler = parseJsonc(fs.readFileSync(path.join(ROOT, 'wrangler.worker.jsonc'), 'utf8'));
  const mentoringVars = mentoringWrangler.vars ?? {};
  if (!['off', 'pilot', 'on'].includes(mentoringVars.MENTORING_VIDEO)) {
    fail('wrangler.worker.jsonc: vars.MENTORING_VIDEO must be "off", "pilot" or "on" (it reads as off, but a typo in a switch is a mistake to fix)');
  }
  for (const secret of ['REALTIMEKIT_API_TOKEN', 'MENTORING_TOKEN_KEY', 'MENTORING_TOKEN_KEY_PREVIOUS']) {
    if (secret in mentoringVars) fail(`wrangler.worker.jsonc: ${secret} is a secret (wrangler secret put), never a var`);
  }
}

// ---------------------------------------------------------------------------
// Booking times (worker/bookings/api.ts, GET /api/bookings/slots).
//
// The one booking read every visitor makes never reaches Postgres per viewer: one shared cache
// entry per service-week, and on a miss booking_slots_shared — granted to service_role only — run
// by the shared-read semaphore, which alone holds the key for it and bounds concurrent misses
// across every colo. The route builds no request of its own, the semaphore's service allowlist
// names exactly that one viewer-independent function, and the per-user limiter fails closed.
// ---------------------------------------------------------------------------
{
  requireText('worker/bookings/api.ts', [
    "export const BOOKING_SLOTS_ROUTE = '/api/bookings/slots'",
    "deps.callSharedServiceRpc('booking_slots_shared'",
    'cacheKeys.bookingSlots(serviceId, weekStart)',
    // the limiter fails closed: a rejected check counts as limited
    '.then((allowed) => !allowed, () => true)',
  ]);
  if (/SUPABASE_SERVICE_ROLE_KEY|rest\/v1|fetch\(/.test(fs.readFileSync(path.join(ROOT, 'worker/bookings/api.ts'), 'utf8'))) {
    fail('worker/bookings/api.ts: the route makes no request of its own — booking_slots_shared goes through callSharedServiceRpc (worker/cache/rpc.ts)');
  }
  // Shared-read may be one global DO or sharded by function+key (sharedReadShardName); both
  // still use the shared-read-rpc:v1 family and callSharedServiceRpc.
  requireText('worker/cache/rpc.ts', ['export async function callSharedServiceRpc', 'shared-read-rpc:v1', 'namespace.idFromName']);
  requireText('worker/index.ts', [
    'const SHARED_READ_SERVICE_RPC_FUNCTIONS = new Set(["booking_slots_shared"]);',
    'handleBookingSlots(request, bookingSlotsDeps(env))',
    'callSharedServiceRpc: (functionName, body) => callSharedServiceRpc(env, functionName, body)',
  ]);
}

// ---------------------------------------------------------------------------
// The edge database transport (Cloudflare Hyperdrive, worker/db/).
//
// The service-role batch paths may reach Postgres over a pooled connection, as a role that can
// execute ten named functions and read no table (docs/runbooks/edge-db.md). Whatever a later
// change does, these have to stay true, and this is where they are checked:
//   - one module holds the driver and the binding. Nothing a viewer's request runs through can
//     see a database credential; the chat hub and the anonymous surface never mention it at all.
//   - every query is a tagged template whose text comes from the allowlist map — no sql.unsafe,
//     no sql.file — and that map equals, name for name, the migration's grants to the role.
//   - the role cannot bypass RLS, has a connection cap and a statement budget, and the migration
//     carries no password or secret.
//   - a driver error's text (it can carry the SQL and the parameters) never leaves the module,
//     and the call metrics carry no identifier.
//   - the switch is born off, and a Worker configured to use the transport declares a real
//     binding named exactly HYPERDRIVE.
// The rule functions take a repository root and return messages, so
// scripts/security-gate-edge-db.test.mjs can run them against fixture trees; the gate runs them
// against this checkout right after their definitions.
// ---------------------------------------------------------------------------
export const EDGE_DB_MODULE = 'worker/db/hyperdrive.ts';
export const EDGE_DB_TRANSPORT = 'worker/db/transport.ts';
export const EDGE_DB_METRICS = 'worker/platform/dbMetrics.ts';
export const EDGE_DB_MIGRATION = 'supabase/migrations/20261008160000_edge_db_role.sql';
export const EDGE_DB_RUNBOOK = 'docs/runbooks/edge-db.md';
export const EDGE_DB_WRANGLER = 'wrangler.worker.jsonc';
/** Besides the transport chooser, only the four service-role paths may import the driver module. */
export const EDGE_DB_CALL_SITES = ['worker/events/consumer.ts', 'worker/events/fold.ts', 'worker/events/fanout.ts', 'worker/feed/leaves.ts'];
/** Per-viewer functions (auth.uid(), the caller's role) that must never run as the edge role. */
export const EDGE_DB_FORBIDDEN_FUNCTIONS = [
  'feed_viewer_vector', 'feed_page_overlay', 'feed_hydrate_posts', 'shorts_record_engagement', 'shorts_check_rate_limit_at',
  'is_admin', 'worker_has_permission',
];
export const EDGE_DB_FORBIDDEN_PREFIXES = ['get_cached_', 'rec_'];
/** The chat hub's objects and the anonymous surface: no database credential, not even the word. */
const EDGE_DB_CREDENTIAL_FREE = [
  'worker/realtime/shard.ts', 'worker/realtime/coordinator.ts', 'worker/realtime/index.ts', 'worker/realtime/api.ts',
  'worker/cache/publicSurface.ts', 'wrangler.realtime.jsonc',
];
/**
 * The other wrangler configs — the Pages project (functions/**), the chatbot and the social
 * Workers — must never carry a hyperdrive binding. `wrangler hyperdrive create` run without
 * `--config` resolves wrangler.jsonc and offers (default Yes) to write the binding into it, which
 * would attach the database credential to the Pages Functions on the next deploy.
 */
export const EDGE_DB_NO_BINDING_CONFIGS = ['wrangler.jsonc', 'wrangler.chatbot.jsonc', 'wrangler.social.jsonc'];
export const EDGE_DB_MIGRATIONS_DIR = 'supabase/migrations';
/** Where a driver import, the binding name and connectionString are looked for (tests included). */
const EDGE_DB_CODE_TREES = ['src', 'worker', 'functions', 'worker-chatbot', 'worker-social', 'scripts'];
const EDGE_DB_SCAN_EXEMPT = [
  /^worker\/db\/[^/]+\.test\.ts$/,
  /^scripts\/security-gate(?:-edge-db\.test)?\.mjs$/,
  /^scripts\/edge-db-setup[^/]*\.mjs$/,
  /^infra\//,
];

const DRIVER_IMPORT = /(?:from|import|require)\s*\(?\s*['"](?:postgres|pg)(?:[/-][^'"]*)?['"]/;
const BINDING_TOKEN = /\bHYPERDRIVE\b/;
const CONNECTION_STRING = /connectionString/;
const UNSAFE_SQL = /\bsql\s*\.\s*(?:unsafe|file)\s*\(/;
/** The one line of worker/index.ts that may name the binding: its Env field. */
const ENV_BINDING_LINE = /^\s*HYPERDRIVE\?: Hyperdrive;\s*(?:\/\/.*)?$/;
const ERROR_LEAK = /\.(?:message|stack|query|parameters)\b/;
const METRICS_INPUTS = /\.search\b|searchParams|\.href\b|headers\.get|\.text\(\)|\.json\(\)|\.formData\(\)|Authorization|CF-Connecting-IP/i;
const ACCOUNT_FIELDS = /\buid\b|user_?id|userId/;

function readIfPresent(root, relative) {
  const absolute = path.join(root, relative);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : null;
}

function collectCodeFiles(root) {
  const files = [];
  const visit = (relativeDirectory) => {
    const absolute = path.join(root, relativeDirectory);
    if (!fs.existsSync(absolute)) return;
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
      const relative = path.posix.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) visit(relative);
      else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) files.push(relative);
    }
  };
  for (const tree of EDGE_DB_CODE_TREES) visit(tree);
  if (fs.existsSync(path.join(root, 'server.ts'))) files.push('server.ts');
  return files;
}

// The JSONC helpers live in ./jsonc.mjs (the console rules use them too); re-exported for the
// edge-transport rule tests, which import them from here.
export { parseJsonc, stripJsonComments };

/** SQL without its `--` and block comments. */
function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

/** The grantees of a GRANT, lower-cased and unquoted, without a trailing `with … option` / `granted by …`. */
function grantees(list) {
  return list.replace(/\b(?:with|granted)\b[\s\S]*$/i, '').split(',').map((name) => name.trim().replace(/^"|"$/g, '').toLowerCase()).filter(Boolean);
}

/** A GRANT's object list split on the commas outside parentheses (a signature has commas of its own). */
function splitGrantObjects(list) {
  const objects = [];
  let depth = 0;
  let current = '';
  for (const ch of list) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      objects.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  objects.push(current);
  return objects.map((item) => item.trim()).filter(Boolean);
}

/**
 * The functions a migration grants EXECUTE on to himmih_edge: every
 *   grant execute|all on function|procedure|routine a(…), b(…) to …;
 * statement, in any schema, whatever the spacing or line breaks, with any number of grantees and
 * either quoting. A function outside public is reported as `schema.name`, so it can never equal an
 * allowlist entry; an object the parser cannot read is reported as written, never dropped.
 * Comments are ignored.
 */
export function edgeGrantedFunctions(sql) {
  const code = stripSqlComments(sql);
  const granted = new Set();
  const pattern = /\bgrant\s+(?:execute|all(?:\s+privileges)?)\s+on\s+(?:function|procedure|routine)\s+([\s\S]*?)\s+to\s+([^;]+);/gi;
  for (const match of code.matchAll(pattern)) {
    if (!grantees(match[2]).includes('himmih_edge')) continue;
    for (const object of splitGrantObjects(match[1])) {
      const named = /^(?:"?([a-z_][a-z0-9_]*)"?\s*\.\s*)?"?([a-z_][a-z0-9_]*)"?\s*(?:\([^)]*\))?$/i.exec(object);
      if (!named) {
        granted.add(object.toLowerCase());
        continue;
      }
      const schema = (named[1] ?? 'public').toLowerCase();
      const name = named[2].toLowerCase();
      granted.add(schema === 'public' ? name : `${schema}.${name}`);
    }
  }
  return granted;
}

/**
 * Role memberships: `grant <roles> to … himmih_edge` — a GRANT without ON is a role grant, whatever
 * the roles are called and however the grantee is quoted. Membership would widen the edge role to
 * that role's power (service_role: everything).
 */
export function edgeMembershipGrants(sql) {
  const found = [];
  for (const match of stripSqlComments(sql).matchAll(/\bgrant\s+([^;]+?)\s+to\s+([^;]+);/gi)) {
    if (/\bon\b/i.test(match[1])) continue;
    if (grantees(match[2]).includes('himmih_edge')) found.push(match[1].trim());
  }
  return found;
}

/**
 * A grant built at run time — `execute format('grant … to himmih_edge', …)`, a dynamic SQL
 * string — is one neither this gate nor a reader can audit against the allowlist. String literals
 * are read one at a time (a doubled quote is an escape), so two unrelated literals around a plain
 * statement never match together.
 */
export function edgeDynamicGrants(sql) {
  const found = [];
  for (const match of stripSqlComments(sql).matchAll(/'((?:[^']|'')*)'/g)) {
    if (/\bgrant\b/i.test(match[1]) && /\bhimmih_edge\b/i.test(match[1])) found.push(match[1]);
  }
  return found;
}

/**
 * True when the file imports edgeTransportFor from the transport module AND calls it by that
 * name — read from the syntax tree, so a comment or a string that mentions the call does not
 * count.
 */
export function choosesWithEdgeTransportFor(relative, source) {
  const sourceFile = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const localNames = new Set();
  let called = false;
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)
      && /(?:^|\/)transport$/.test(node.moduleSpecifier.text)
      && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
      for (const element of node.importClause.namedBindings.elements) {
        if ((element.propertyName ?? element.name).text === 'edgeTransportFor') localNames.add(element.name.text);
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && localNames.has(node.expression.text)) called = true;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return localNames.size > 0 && called;
}

/** The keys of EDGE_FUNCTIONS in worker/db/hyperdrive.ts, read from the syntax tree; null when absent. */
export function edgeAllowlistedFunctions(source) {
  const sourceFile = ts.createSourceFile(EDGE_DB_MODULE, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let names = null;
  const unwrap = (node) => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node)) {
      return unwrap(node.expression);
    }
    if (ts.isCallExpression(node) && node.arguments.length > 0) return unwrap(node.arguments[0]);
    return node;
  };
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'EDGE_FUNCTIONS' && node.initializer) {
      const literal = unwrap(node.initializer);
      if (ts.isObjectLiteralExpression(literal)) {
        names = literal.properties
          .map((property) => (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : null))
          .filter((name) => name !== null);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return names;
}

/** Whitespace-insensitive, case-insensitive "contains" for SQL invariants. */
function containsSql(sql, needle) {
  const normalise = (text) => text.toLowerCase().replace(/\s+/g, ' ');
  return normalise(sql).includes(normalise(needle));
}

function driverModuleFailures(root) {
  const out = [];
  const source = readIfPresent(root, EDGE_DB_MODULE);
  if (source === null) {
    out.push(`${EDGE_DB_MODULE}: missing — the edge transport's only driver module`);
    return { out, allowlist: null };
  }
  if (!source.includes('--caching-disabled')) {
    out.push(`${EDGE_DB_MODULE}: the header must state that the Hyperdrive config is created with --caching-disabled`);
  }
  if (!DRIVER_IMPORT.test(source)) out.push(`${EDGE_DB_MODULE}: must import the Postgres driver (it is the one module allowed to)`);
  if (ERROR_LEAK.test(source)) {
    out.push(`${EDGE_DB_MODULE}: must not reference .message, .stack, .query or .parameters — a driver error carries the SQL and the parameters; only .code may leave`);
  }
  if (UNSAFE_SQL.test(source)) out.push(`${EDGE_DB_MODULE}: sql.unsafe( / sql.file( are forbidden; every query is a tagged template built from EDGE_FUNCTIONS`);

  const sourceFile = ts.createSourceFile(EDGE_DB_MODULE, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let clientsCreated = 0;
  let moduleScopeClients = 0;
  let endsInFinally = 0;
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'postgres') {
      clientsCreated += 1;
      let ancestor = node.parent;
      let insideFunction = false;
      while (ancestor) {
        if (ts.isFunctionLike(ancestor)) { insideFunction = true; break; }
        ancestor = ancestor.parent;
      }
      if (!insideFunction) moduleScopeClients += 1;
    }
    if (ts.isTryStatement(node) && node.finallyBlock) {
      const scan = (inner) => {
        if (ts.isAwaitExpression(inner) && ts.isCallExpression(inner.expression)
          && inner.expression.expression.getText(sourceFile).replace(/\s+/g, '') === 'sql.end') {
          endsInFinally += 1;
        }
        ts.forEachChild(inner, scan);
      };
      scan(node.finallyBlock);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (clientsCreated === 0) out.push(`${EDGE_DB_MODULE}: no postgres(...) client is created — the module does nothing`);
  if (moduleScopeClients > 0) out.push(`${EDGE_DB_MODULE}: the client must be created inside a function, never at module scope`);
  if (endsInFinally === 0) out.push(`${EDGE_DB_MODULE}: every client must be closed with \`await sql.end(\` inside a finally block`);

  const allowlist = edgeAllowlistedFunctions(source);
  if (allowlist === null) out.push(`${EDGE_DB_MODULE}: EDGE_FUNCTIONS (an object literal keyed by function name) is missing`);
  return { out, allowlist };
}

function migrationFailures(root, allowlist) {
  const out = [];
  const sql = readIfPresent(root, EDGE_DB_MIGRATION);
  if (sql === null) {
    out.push(`${EDGE_DB_MIGRATION}: missing — the edge role's grants are the allowlist worker/db/hyperdrive.ts is checked against`);
    return out;
  }
  for (const required of [
    'nobypassrls', 'nosuperuser', 'connection limit 12', "set statement_timeout = '30s'", "set lock_timeout = '5s'",
    'revoke all on all tables in schema public from himmih_edge',
  ]) {
    if (!containsSql(sql, required)) out.push(`${EDGE_DB_MIGRATION}: missing mandatory role invariant: ${required}`);
  }
  if (/password\s+'[^']{8,}'/i.test(sql)) out.push(`${EDGE_DB_MIGRATION}: a migration must not carry a password — the SCRAM verifier is set out of band`);
  if (/[0-9a-f]{48,}/i.test(sql)) out.push(`${EDGE_DB_MIGRATION}: a migration must not contain a secret`);
  const code = stripSqlComments(sql);
  if (/(?:^|[^a-z_])(?:bypassrls|superuser|createrole|createdb|replication)\b/i.test(code)) {
    out.push(`${EDGE_DB_MIGRATION}: the edge role may only ever be NOBYPASSRLS / NOSUPERUSER / NOCREATEROLE / NOCREATEDB / NOREPLICATION`);
  }
  if (/\bgrant\s+(?:execute|all)[^;]*\bon\s+all\s+(?:functions|procedures|routines)\b[^;]*\bto\b[^;]*\bhimmih_edge\b/i.test(code)) {
    out.push(`${EDGE_DB_MIGRATION}: a blanket grant on all functions to himmih_edge is forbidden — each function is granted by name`);
  }
  if (edgeMembershipGrants(sql).length > 0) {
    out.push(`${EDGE_DB_MIGRATION}: himmih_edge must not be made a member of another role (that would widen it to that role's power)`);
  }
  if (edgeDynamicGrants(sql).length > 0) {
    out.push(`${EDGE_DB_MIGRATION}: a grant to himmih_edge built at run time (a string, execute format) cannot be audited against EDGE_FUNCTIONS — write it as a plain statement`);
  }

  const granted = edgeGrantedFunctions(sql);
  if (granted.size === 0) out.push(`${EDGE_DB_MIGRATION}: no \`grant execute on function public.<name>(...) to himmih_edge;\` line found`);
  for (const name of granted) {
    if (EDGE_DB_FORBIDDEN_FUNCTIONS.includes(name) || EDGE_DB_FORBIDDEN_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      out.push(`${EDGE_DB_MIGRATION}: ${name} is a per-viewer function and must never be granted to himmih_edge`);
    }
  }
  if (allowlist !== null) {
    for (const name of allowlist) {
      if (!granted.has(name)) out.push(`${EDGE_DB_MODULE}: EDGE_FUNCTIONS lists ${name}, which ${EDGE_DB_MIGRATION} does not grant to himmih_edge`);
      if (EDGE_DB_FORBIDDEN_FUNCTIONS.includes(name) || EDGE_DB_FORBIDDEN_PREFIXES.some((prefix) => name.startsWith(prefix))) {
        out.push(`${EDGE_DB_MODULE}: EDGE_FUNCTIONS must not contain the per-viewer function ${name}`);
      }
    }
    for (const name of granted) {
      if (!allowlist.includes(name)) out.push(`${EDGE_DB_MIGRATION}: grants ${name} to himmih_edge but EDGE_FUNCTIONS in ${EDGE_DB_MODULE} does not list it`);
    }
  }
  return out;
}

/**
 * The allowlist check reads ONE migration, so the role must be touched in no other: a later
 * `grant … to himmih_edge` elsewhere would pass CI (the disposable suites apply only their own
 * migrations) and widen the role in production with no signal. Comments may mention it.
 */
function otherMigrationFailures(root) {
  const out = [];
  const directory = path.join(root, EDGE_DB_MIGRATIONS_DIR);
  if (!fs.existsSync(directory)) return out;
  for (const entry of fs.readdirSync(directory).sort()) {
    if (!entry.endsWith('.sql')) continue;
    const relative = `${EDGE_DB_MIGRATIONS_DIR}/${entry}`;
    if (relative === EDGE_DB_MIGRATION) continue;
    if (/\bhimmih_edge\b/i.test(stripSqlComments(fs.readFileSync(path.join(directory, entry), 'utf8')))) {
      out.push(`${relative}: himmih_edge may be created, granted, revoked or altered only in ${EDGE_DB_MIGRATION}, where the allowlist check and the fail-closed audit see it`);
    }
  }
  return out;
}

/** The Pages project and the other Workers: no hyperdrive key, in no environment. */
function noBindingConfigFailures(root) {
  const out = [];
  for (const relative of EDGE_DB_NO_BINDING_CONFIGS) {
    const text = readIfPresent(root, relative);
    if (text === null) {
      out.push(`${relative}: missing`);
      continue;
    }
    let config;
    try {
      config = parseJsonc(text);
    } catch (error) {
      out.push(`${relative}: not parseable as JSONC (${error instanceof Error ? error.message : 'unknown error'})`);
      continue;
    }
    const carriers = [config, ...Object.values(config?.env ?? {})];
    if (carriers.some((entry) => entry && typeof entry === 'object' && 'hyperdrive' in entry)) {
      out.push(`${relative}: a hyperdrive binding belongs only in ${EDGE_DB_WRANGLER} — run every \`wrangler hyperdrive\` and \`wrangler cert\` command with --config ${EDGE_DB_WRANGLER} and answer "n" when wrangler offers to add the binding`);
    }
  }
  return out;
}

function containmentFailures(root) {
  const out = [];
  for (const relative of collectCodeFiles(root)) {
    if (relative === EDGE_DB_MODULE || EDGE_DB_SCAN_EXEMPT.some((pattern) => pattern.test(relative))) continue;
    const text = fs.readFileSync(path.join(root, relative), 'utf8');
    if (UNSAFE_SQL.test(text)) out.push(`${relative}: sql.unsafe( / sql.file( are forbidden everywhere`);
    if (DRIVER_IMPORT.test(text)) out.push(`${relative}: only ${EDGE_DB_MODULE} may import a Postgres driver`);
    if (CONNECTION_STRING.test(text)) out.push(`${relative}: only ${EDGE_DB_MODULE} may touch connectionString`);
    // A test may bind a fake HYPERDRIVE to drive the chooser; it still may not import the driver.
    if (BINDING_TOKEN.test(text) && !/\.test\.[cm]?[jt]sx?$/.test(relative)) {
      if (relative === 'worker/index.ts') {
        for (const line of text.split('\n')) {
          if (BINDING_TOKEN.test(line) && !ENV_BINDING_LINE.test(line)) {
            out.push(`worker/index.ts: HYPERDRIVE may appear only as the Env field \`HYPERDRIVE?: Hyperdrive;\`, never be read — only ${EDGE_DB_MODULE} does`);
            break;
          }
        }
      } else {
        out.push(`${relative}: only ${EDGE_DB_MODULE} may read the HYPERDRIVE binding`);
      }
    }
    if (relative.startsWith('worker/') && relative !== EDGE_DB_TRANSPORT && !EDGE_DB_CALL_SITES.includes(relative)
      && /from\s+['"][^'"]*\/db\/hyperdrive['"]/.test(text)) {
      out.push(`${relative}: only worker/db/transport.ts and the four service-role paths (${EDGE_DB_CALL_SITES.join(', ')}) may import ${EDGE_DB_MODULE}`);
    }
  }
  // The word "Postgres" in prose is allowed (publicSurface.ts explains why a crawler must not reach
  // it); anything that could carry or name a database credential is not.
  const credentialMention = /hyperdrive|himmih_edge|postgres(?:ql)?:\/\//i;
  for (const relative of EDGE_DB_CREDENTIAL_FREE) {
    const text = readIfPresent(root, relative);
    if (text === null) out.push(`${relative}: missing`);
    else if (credentialMention.test(text) || DRIVER_IMPORT.test(text) || CONNECTION_STRING.test(text)) {
      out.push(`${relative}: the chat hub and the anonymous surface must not mention Hyperdrive, the edge role, a Postgres driver or a connection string — they hold no database credential`);
    }
  }
  for (const relative of EDGE_DB_CALL_SITES) {
    const text = readIfPresent(root, relative);
    if (text !== null && /\bedgeDbCall\b/.test(text) && !choosesWithEdgeTransportFor(relative, text)) {
      out.push(`${relative}: a call site that uses edgeDbCall must import edgeTransportFor from worker/db/transport and call it (the switch, the kill flag and the circuit), and keep its PostgREST fallback`);
    }
  }
  return out;
}

function transportFailures(root) {
  const out = [];
  const text = readIfPresent(root, EDGE_DB_TRANSPORT);
  if (text === null) {
    out.push(`${EDGE_DB_TRANSPORT}: missing — the switch and the circuit`);
    return out;
  }
  if (!text.includes('parseRolloutPercent(')) out.push(`${EDGE_DB_TRANSPORT}: EDGE_DB_PERCENT must be read with parseRolloutPercent(`);
  if (!text.includes("=== 'on'")) out.push(`${EDGE_DB_TRANSPORT}: the mode must be compared exactly (=== 'on'); anything else is off`);
  if (!text.includes(": 'off'")) out.push(`${EDGE_DB_TRANSPORT}: the mode's only default is 'off'`);
  for (const match of text.matchAll(/parseRolloutPercent\(([^()]*)\)/g)) {
    const fallback = match[1].split(',')[1];
    if (fallback === undefined || fallback.trim() !== '0') out.push(`${EDGE_DB_TRANSPORT}: parseRolloutPercent must fall back to 0 — a blank or mistyped percent means nobody`);
  }
  // A default is an assignment (`mode = 'on'`), a nullish/or fallback, or a ternary's else branch.
  if (/[^=!<>]=\s*'(?:on|shadow)'|(?:\?\?|\|\||:)\s*'(?:on|shadow)'/.test(text)) {
    out.push(`${EDGE_DB_TRANSPORT}: no default may be 'on' or 'shadow'`);
  }
  return out;
}

function metricsFailures(root) {
  const out = [];
  const text = readIfPresent(root, EDGE_DB_METRICS);
  if (text === null) {
    out.push(`${EDGE_DB_METRICS}: missing`);
    return out;
  }
  if (METRICS_INPUTS.test(text)) out.push(`${EDGE_DB_METRICS}: database call metrics must not read a query string, a header, a body, credentials or an IP address`);
  const start = text.indexOf('export function dbDataPoint');
  if (start === -1) out.push(`${EDGE_DB_METRICS}: the data point builder dbDataPoint is missing`);
  else if (ACCOUNT_FIELDS.test(text.slice(start))) out.push(`${EDGE_DB_METRICS}: dbDataPoint must not write an account id to Analytics Engine`);
  return out;
}

function wranglerFailures(root) {
  const out = [];
  const text = readIfPresent(root, EDGE_DB_WRANGLER);
  if (text === null) {
    out.push(`${EDGE_DB_WRANGLER}: missing`);
    return out;
  }
  let config;
  try {
    config = parseJsonc(text);
  } catch (error) {
    out.push(`${EDGE_DB_WRANGLER}: not parseable as JSONC (${error instanceof Error ? error.message : 'unknown error'})`);
    return out;
  }
  const vars = config.vars ?? {};
  for (const name of ['EDGE_DB', 'EDGE_DB_PATHS', 'EDGE_DB_PERCENT']) {
    if (typeof vars[name] !== 'string') out.push(`${EDGE_DB_WRANGLER}: vars.${name} must be declared as a string (the switch is explicit, born "off")`);
  }
  if (typeof vars.EDGE_DB === 'string' && !['off', 'shadow', 'on'].includes(vars.EDGE_DB)) {
    out.push(`${EDGE_DB_WRANGLER}: vars.EDGE_DB must be "off", "shadow" or "on" (it reads as off, but a typo in a switch is a mistake to fix)`);
  }
  const datasets = Array.isArray(config.analytics_engine_datasets) ? config.analytics_engine_datasets : [];
  if (!datasets.some((entry) => entry && entry.binding === 'DB_METRICS' && entry.dataset === 'himmih_db')) {
    out.push(`${EDGE_DB_WRANGLER}: analytics_engine_datasets must declare { "binding": "DB_METRICS", "dataset": "himmih_db" } — the transport decision is a measurement`);
  }
  const bindings = Array.isArray(config.hyperdrive) ? config.hyperdrive : [];
  for (const entry of bindings) {
    if (!entry || entry.binding !== 'HYPERDRIVE') out.push(`${EDGE_DB_WRANGLER}: the only hyperdrive binding allowed is named exactly HYPERDRIVE`);
    else if (typeof entry.id !== 'string' || !/^[0-9a-f]{32}$/.test(entry.id)) out.push(`${EDGE_DB_WRANGLER}: the HYPERDRIVE binding must carry the real config id, not a placeholder`);
  }
  if (['shadow', 'on'].includes(vars.EDGE_DB) && !bindings.some((entry) => entry && entry.binding === 'HYPERDRIVE')) {
    out.push(`${EDGE_DB_WRANGLER}: EDGE_DB is "${vars.EDGE_DB}" but no hyperdrive binding named HYPERDRIVE is declared — uncomment the block with the real id first`);
  }
  return out;
}

function runbookFailures(root) {
  const text = readIfPresent(root, EDGE_DB_RUNBOOK);
  if (text === null) return [`${EDGE_DB_RUNBOOK}: missing — the runbook must exist and document that the Hyperdrive config is created with --caching-disabled`];
  if (!text.includes('--caching-disabled')) return [`${EDGE_DB_RUNBOOK}: must document that the Hyperdrive config is created with --caching-disabled`];
  return [];
}

/** Every edge-transport rule, against the tree at `root`. Pure: returns messages, never exits. */
export function edgeDbTransportFailures(root) {
  const { out, allowlist } = driverModuleFailures(root);
  return [
    ...out,
    ...migrationFailures(root, allowlist),
    ...otherMigrationFailures(root),
    ...containmentFailures(root),
    ...transportFailures(root),
    ...metricsFailures(root),
    ...wranglerFailures(root),
    ...noBindingConfigFailures(root),
    ...runbookFailures(root),
  ];
}

for (const failure of edgeDbTransportFailures(ROOT)) fail(failure);

// ---------------------------------------------------------------------------
// Card payments (HandyPay, worker/billing/payments/, DESIGN-FINAL 5.10).
//
// The money moves through one door: a closed list of `payment_*` database functions, reached from
// worker/billing/payments/ alone, with the service key held by one module. The webhook trusts a
// request only after its header looks signed and its HMAC verifies, in that order, and reads no
// more bytes than the cap before either. The API key and the signing secrets are Worker secrets
// that no log line, var or browser bundle may name; the fee flag is a literal; a migration carries
// no key. Every rule below takes a repository root and the list of its source files and returns
// messages, so scripts/security-gate-edge-db.test.mjs can run each one against a fixture tree that
// breaks it; the gate runs them against this checkout right after their definitions.
// `testkit.ts` is a test double and is treated as a test file, like `*.test.ts`.
// ---------------------------------------------------------------------------
export const PAYMENTS_DIR = 'worker/billing/payments/';
/** The three Worker secrets of the card flows (worker/billing/handypay/config.ts). */
export const PAYMENT_SECRET_NAMES = ['HIMMIH_PAY', 'HIMMIH_PAY_WEBHOOK_SECRET', 'HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS'];
/**
 * Every `payment_*` function the Worker may call (DESIGN-FINAL Appendix 12.4): the union of the three
 * lists in worker/billing/payments/service.ts, which this must equal name for name. A new function
 * is a reviewer's edit of BOTH.
 */
export const PAYMENT_RPC_NAMES = [
  'payment_attach_session', 'payment_fail_checkout', 'payment_resolve_subject', 'payment_touch_check',
  'payment_apply_session', 'payment_apply_subscription', 'payment_flag_reversal', 'payment_finish_refund',
  'payment_event_claim', 'payment_event_take', 'payment_event_finish', 'payment_event_due',
  'payment_sweep_candidates', 'payment_subscription_candidates', 'payment_task_due', 'payment_task_finish',
  'payment_record_provider_health', 'payment_record_provider_failure', 'payment_provider_subscription_for_user',
  'payment_reconcile_subscriptions', 'payment_purge_events',
  'payment_card_catalog', 'payment_begin_checkout', 'payment_begin_service_booking_checkout', 'payment_my_checkout', 'payment_my_card_subscription',
  'payment_card_catalog_business', 'payment_begin_business_checkout',
  'payment_attach_payment_intent', 'payment_apply_payment_intent',
  'payment_admin_state', 'payment_admin_set_card', 'payment_admin_set_card_items', 'payment_admin_list',
  'payment_admin_list_events', 'payment_admin_begin_refund', 'payment_admin_resolve_refund', 'payment_admin_resolve',
  'payment_admin_get',
];
/**
 * The non-test files under worker/ that reference SUPABASE_SERVICE_ROLE_KEY. The key opens every table, so
 * a NEW reader fails the gate until a reviewer decides it belongs here. `service.ts` is the one payments
 * module that names (and sends) the key; the payments' environment type takes its field from there.
 */
export const SERVICE_KEY_READERS = [
  'worker/sso/core.ts', 'worker/search/indexer.ts', 'worker/mentoring/api.ts', 'worker/mentoring/config.ts',
  'worker/mentoring/provision.ts',   'worker/index.ts', 'worker/jobs/dbJobs.ts', 'worker/jobs/suggestionNotify.ts', 'worker/jobs/trustJobs.ts', 'worker/feed/leaves.ts',
  'worker/events/fanout.ts', 'worker/events/fold.ts', 'worker/events/api.ts', 'worker/events/consumer.ts',
  'worker/events/socialConsumer.ts',
  'worker/cache/rpc.ts', 'worker/business/api.ts', 'worker/auth/gateway.ts', 'worker/ads/api.ts',
  'worker/billing/payments/service.ts',
  // Bank-transfer evidence (20261106170400): record, purge_due and forget_keys only, through its own allowlist.
  'worker/transferEvidence.ts',
  // Weekly public-source base (20261113203000): claim and store only, through its own allowlist.
  'worker/ai/sourceRefresh.ts',
  // Feed fan-out Worker (ADR 0001, 2026-12-26): the fan-out RPCs and the counter
  // flush need the service key, as they already did inside worker/index.ts and
  // worker/events/fanout.ts. NOTE: the check below only scans paths under
  // 'worker/', so this entry documents the reviewer decision rather than
  // satisfying the check — the gate should also scan worker-feed*/ (follow-up).
  'worker-feed-fanout/index.ts',
  // Ads and Business Workers (ADR 0002, 2026-12-26): the gateways need the
  // service key for their service RPCs (ads_sso_redeem and media asset
  // registration in Ads; platform_sso_redeem and media asset registration in
  // Business), as they already did inside worker/index.ts. Same NOTE as above:
  // the check only scans 'worker/', so these entries document the reviewer
  // decision — the gate should also scan worker-ads/ and worker-business/
  // (follow-up).
  'worker-ads/index.ts',
  'worker-business/index.ts',
];
/** The regenerated database types list every function of the schema, the payment ones included. */
const PAYMENT_RPC_NAMED_IN = new Set(['src/lib/database.types.ts']);
/** Written once the processor's own tables and columns are dropped (supabase/migrations, slice S3). */
export const PROCESSOR_CONTRACT_MIGRATION = 'supabase/migrations/20261106120200_payments_contract_drop_stripe.sql';
/**
 * The previous processor's identifiers: upper-case env names, its API host, its signature header, its
 * column names and its hosts. NOT a bare case-insensitive word: `stripEach`, `stripes` and palette
 * comments contain it.
 */
// Block re-introducing Stripe as a first-party processor (UPPERCASE env keys, webhook header,
// legacy stripe_*_id columns). Case-sensitive on purpose: HandyPay Connect uses `stripe_account`
// and the Elements SDK lives under `@stripe/*` — those must not trip this gate.
const PROCESSOR_IDENTIFIER = /\bSTRIPE_[A-Z0-9_]+|Stripe-Signature|\bstripe_(?:customer|subscription|invoice|price|product)_id\b/;
/** The host list of the checkout-URL guard, and the legal text that names the payment partner. */
const PROCESSOR_IDENTIFIER_EXEMPT = ['src/lib/trustedCheckout.ts', 'src/content/legal/'];
/** Names that must never be an argument of a console call under worker/billing/: a credential or what authenticates a request. */
const SECRET_LOG_NAME = /^(?:api_?key|webhook_?secrets?|secrets?|signatures?|authorization)$|^HIMMIH_PAY/i;
/** What carries the request itself — the body, its text, the headers (which hold the signature and the Authorization header). */
const REQUEST_CARRIER_LOG_NAME = /^(?:body|raw|rawBody|bodyText|header|headers|text)$/;
/** A call that reads the body of a request without a cap. */
const UNBOUNDED_BODY_READ = /(?:^|\.)(?:request|req)\.(?:json|text|arrayBuffer|formData|blob)$/;
/**
 * What the webhook handler must not do before the signature is verified: read the body unbounded, parse anything, hash it, claim
 * an event, touch the database or the KV. (The bounded read, `readBody`, and the header tests are the only work that comes first.)
 */
const BEFORE_VERIFY_FORBIDDEN_CALL = /^(?:JSON\.parse|parse\w*|shape\w*|claim\w*|paymentsServiceRpc|spillEvent|processClaimedEvent|sha256Hex|subjectOf|isFreshEvent|acknowledgeUnusable)$|^(?:request|req)\.(?:json|text|arrayBuffer|formData|blob|clone)$/;

const isPaymentsTestDouble = (relative) => /(?:^|\/)testkit\.ts$/.test(relative);

/** TypeScript without its comments, so prose about a rule never satisfies (or breaks) the rule. */
function codeWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function readIfExists(root, relative) {
  const file = path.join(root, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** `requireText` for a root: a missing file is a failure, never an exception. */
function missingText(root, relative, requiredParts) {
  const text = readIfExists(root, relative);
  if (text === null) return [`${relative}: missing`];
  return requiredParts.filter((required) => !text.includes(required)).map((required) => `${relative}: missing mandatory security invariant: ${required}`);
}

/** Every node of a source file, depth first. */
function walkNodes(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walkNodes(child, visit));
}

function parseSource(relative, text) {
  return ts.createSourceFile(relative, text, ts.ScriptTarget.Latest, true, relative.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

/**
 * The order inside the webhook handler, read from the syntax tree and not from where words happen to sit: before the signature is
 * verified nothing is parsed, hashed, claimed or sent to the database, no request body is read but through the bounded reader,
 * and the verdict gates the handler — `if (!(await verifyHandyPaySignature(...))) return ...` (L3-1).
 */
function webhookOrderFailures(webhookPath, text) {
  const out = [];
  const source = parseSource(webhookPath, text);
  let handler = null;
  walkNodes(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined && node.name.text === 'handleHandyPayWebhook') handler = node;
  });
  if (handler === null || handler.body === undefined) return [`${webhookPath}: handleHandyPayWebhook is missing`];
  let verify = null;
  walkNodes(handler.body, (node) => {
    if (verify === null && ts.isCallExpression(node) && node.expression.getText(source) === 'verifyHandyPaySignature') verify = node;
  });
  if (verify === null) return [`${webhookPath}: handleHandyPayWebhook must call verifyHandyPaySignature`];
  const verifyStart = verify.getStart(source);
  walkNodes(handler.body, (node) => {
    if (!ts.isCallExpression(node) || node.getStart(source) >= verifyStart) return;
    const callee = node.expression.getText(source);
    if (BEFORE_VERIFY_FORBIDDEN_CALL.test(callee)) out.push(`${webhookPath}: ${callee}() runs before the signature is verified — nothing may be read, parsed, hashed or stored for a request that is not proven authentic`);
  });
  // The verdict must decide: the call sits in the condition of an `if (!…)` whose branch leaves the handler.
  let gate = verify.parent;
  while (ts.isAwaitExpression(gate) || ts.isParenthesizedExpression(gate)) gate = gate.parent;
  let decided = false;
  if (ts.isPrefixUnaryExpression(gate) && gate.operator === ts.SyntaxKind.ExclamationToken) {
    let holder = gate.parent;
    while (ts.isParenthesizedExpression(holder)) holder = holder.parent;
    if (ts.isIfStatement(holder) && holder.expression.getStart(source) <= gate.getStart(source) && holder.expression.getEnd() >= gate.getEnd()) {
      const branch = holder.thenStatement;
      const last = ts.isBlock(branch) ? branch.statements[branch.statements.length - 1] : branch;
      decided = last !== undefined && (ts.isReturnStatement(last) || ts.isThrowStatement(last));
    }
  }
  if (!decided) out.push(`${webhookPath}: the result of verifyHandyPaySignature must gate the handler: if (!(await verifyHandyPaySignature(…))) return …`);
  return out;
}

/** Items 1, 2, 7 and 14: the webhook, the service door, the bot-defense exemption, the spill. */
function paymentsModuleFailures(root) {
  const out = [];
  const webhookPath = `${PAYMENTS_DIR}webhook.ts`;
  out.push(...missingText(root, webhookPath, [
    'HANDYPAY_WEBHOOK_MAX_BODY_BYTES', 'readBoundedBody', 'verifyHandyPaySignature(', 'HANDYPAY_SIGNATURE_HEADER',
    "return deps.json({ error: 'Not found.' }, 404)",
    // The two numbers that bound what an unauthenticated caller can make this route do: the cap on the body it reads before
    // the HMAC exists, and the shape of a signature header (L3-1, L7-3).
    'export const HANDYPAY_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;',
    'const SIGNATURE_SHAPE = /^sha256=[0-9a-fA-F]{64}$/;',
  ]));
  const webhook = readIfExists(root, webhookPath);
  if (webhook !== null) {
    const code = codeWithoutComments(webhook);
    // The declared length is looked at before a byte is read, and the header must look signed before the body is read at all:
    // a request that cannot be authentic costs one header test, no allocation and no HMAC.
    const declared = code.indexOf("'Content-Length'");
    const bounded = code.indexOf('deps.readBoundedBody(');
    if (declared < 0 || bounded < 0 || declared > bounded) {
      out.push(`${webhookPath}: the declared Content-Length must be checked before the body is read`);
    }
    const handler = code.slice(code.indexOf('export async function handleHandyPayWebhook'));
    const shape = handler.indexOf('SIGNATURE_SHAPE.test(');
    const read = handler.indexOf('readBody(request');
    if (shape < 0 || read < 0 || shape > read) {
      out.push(`${webhookPath}: the signature header's shape must be checked before the body is read`);
    }
    const verify = handler.indexOf('verifyHandyPaySignature(');
    const parse = handler.indexOf('parseHandyPayEvent(');
    if (verify < 0 || parse < 0 || verify > parse) {
      out.push(`${webhookPath}: the signature must be verified before the event is parsed`);
    }
    out.push(...webhookOrderFailures(webhookPath, webhook));
  }

  out.push(...missingText(root, `${PAYMENTS_DIR}service.ts`, [
    'export const PAYMENTS_SERVICE_RPCS = new Set([',
    'export async function paymentsServiceRpc',
    'if (!PAYMENTS_SERVICE_RPCS.has(fn)) throw',
  ]));
  const service = readIfExists(root, `${PAYMENTS_DIR}service.ts`);
  if (service !== null) {
    const lists = [...codeWithoutComments(service).matchAll(/export const PAYMENTS_(?:SERVICE|MEMBER|STAFF)_RPCS = new Set\(\[([\s\S]*?)\]\)/g)];
    const named = new Set(lists.flatMap((list) => [...list[1].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1])));
    const wanted = new Set(PAYMENT_RPC_NAMES);
    for (const name of named) if (!wanted.has(name)) out.push(`${PAYMENTS_DIR}service.ts: ${name} is not on the reviewed list PAYMENT_RPC_NAMES (scripts/security-gate.mjs)`);
    for (const name of wanted) if (!named.has(name)) out.push(`${PAYMENTS_DIR}service.ts: ${name} is on the reviewed list PAYMENT_RPC_NAMES but not in the allowlists`);
  }

  // The route is exempt from bot defence by path (the processor is not a browser) — only because the
  // HMAC check above is what authenticates it — and the Pages proxy gets no shape-only exemption for it:
  // a request that merely LOOKS like the processor's is forgeable, so it keeps spending the general bucket.
  out.push(...missingText(root, 'worker/botDefense.ts', ['if (pathname === "/api/credits/webhook") return true;']));
  const proxy = readIfExists(root, 'functions/api/[[path]].ts');
  if (proxy !== null && /handypay/i.test(proxy)) {
    out.push('functions/api/[[path]].ts: the Pages proxy must not name the payment processor — no shape-only exemption for its webhook');
  }
  // The platform answers on its own hosts only: a *.pages.dev deployment host sits outside the zone's
  // protections and must never reach the production API (2026-11-07 audit).
  out.push(...missingText(root, 'functions/_middleware.ts', ["pagesDevRedirect(request) ?? next()"]));
  out.push(...missingText(root, 'functions/pagesDevRedirect.ts', ["host.endsWith('.pages.dev')", "status: 301", "CANONICAL_ORIGIN = 'https://immitrip.com'"]));

  // A parked webhook event is a record of ids and a hash, never the body: the keys of the record are fixed.
  const spillPath = `${PAYMENTS_DIR}spill.ts`;
  out.push(...missingText(root, spillPath, ["export const SPILL_PREFIX = 'pay-spill:'"]));
  const spill = readIfExists(root, spillPath);
  if (spill !== null) {
    const record = /export interface SpillRecord \{([\s\S]*?)\n\}/.exec(codeWithoutComments(spill));
    const keys = record ? [...record[1].matchAll(/readonly (\w+)\s*:/g)].map((match) => match[1]).sort() : null;
    const allowed = ['created', 'event_id', 'livemode', 'sha256', 'subject', 'type'];
    if (keys === null || keys.join() !== allowed.join()) {
      out.push(`${spillPath}: SpillRecord must list exactly ${allowed.join(', ')} — a parked event carries ids and a hash, never the body`);
    }
  }
  return out;
}

/** Items 3, 4 and 5: the secrets stay secret, no log line carries one, and no body is read unbounded. */
function paymentsSecretFailures(root, files) {
  const out = [];
  const wranglerText = readIfExists(root, 'wrangler.worker.jsonc');
  const vars = wranglerText === null ? {} : parseJsonc(wranglerText).vars ?? {};
  for (const secret of PAYMENT_SECRET_NAMES) {
    if (secret in vars) out.push(`wrangler.worker.jsonc: ${secret} is a secret (wrangler secret put), never a var`);
  }
  for (const relative of files.filter((file) => file.startsWith('src/'))) {
    const text = readIfExists(root, relative);
    if (text !== null && PAYMENT_SECRET_NAMES.some((secret) => text.includes(secret))) {
      out.push(`${relative}: the payment secrets are Worker secrets and must never be referenced in the browser bundle`);
    }
  }
  for (const relative of files.filter((file) => file.startsWith('worker/billing/') && !isPaymentsTestDouble(file))) {
    const text = readIfExists(root, relative);
    if (text === null) continue;
    walkNodes(parseSource(relative, text), (node) => {
      if (!ts.isCallExpression(node)) return;
      const callee = node.expression.getText();
      // A body is read through deps.readBoundedJson / readBoundedBody, which stop at a cap.
      if (UNBOUNDED_BODY_READ.test(callee)) out.push(`${relative}: ${callee} reads an unbounded body — use deps.readBoundedJson`);
      if (!/^console\.(?:log|error|warn|info|debug)$/.test(callee)) return;
      // A console line that names a credential is a credential in the logs, whatever the message says.
      for (const argument of node.arguments) {
        walkNodes(argument, (inner) => {
          if (ts.isIdentifier(inner) && SECRET_LOG_NAME.test(inner.text)) {
            out.push(`${relative}: a console call must never carry ${inner.text} (the key, the signing secrets, the signature and the Authorization header are logged by nobody)`);
          }
          // The request itself: a body, its text, the headers (they hold the signature and the Authorization header).
          if (ts.isIdentifier(inner) && REQUEST_CARRIER_LOG_NAME.test(inner.text)) {
            out.push(`${relative}: a console call must never carry ${inner.text} (a request body, its text and its headers are logged by nobody)`);
          }
          // env['HIMMIH_PAY'] is the same secret as env.HIMMIH_PAY.
          if (ts.isElementAccessExpression(inner) && ts.isStringLiteralLike(inner.argumentExpression) && SECRET_LOG_NAME.test(inner.argumentExpression.text)) {
            out.push(`${relative}: a console call must never carry ${inner.argumentExpression.text} (read by its string name)`);
          }
        });
      }
    });
  }
  return out;
}

/** Items 10, 11, 12 and 6: the fee flag, the service key's readers, who may name a payment function, the old processor. */
function paymentsContainmentFailures(root, files) {
  const out = [];
  const production = files.filter((file) => !isPaymentsTestDouble(file));
  const allowedReaders = new Set(SERVICE_KEY_READERS);
  for (const relative of production) {
    const text = readIfExists(root, relative);
    if (text === null) continue;
    const code = codeWithoutComments(text);
    if (relative.startsWith('worker/') && text.includes('SUPABASE_SERVICE_ROLE_KEY') && !allowedReaders.has(relative)) {
      out.push(`${relative}: references SUPABASE_SERVICE_ROLE_KEY but is not on SERVICE_KEY_READERS (scripts/security-gate.mjs) — a new reader of the service key needs a reviewer's decision`);
    }
    if (!relative.startsWith(PAYMENTS_DIR) && !PAYMENT_RPC_NAMED_IN.has(relative)) {
      const named = PAYMENT_RPC_NAMES.find((name) => new RegExp(`\\b${name}\\b`).test(code));
      if (named) out.push(`${relative}: names the payment function ${named} — only ${PAYMENTS_DIR} may reach them`);
    }
    // The fee is the merchant's: the amount the member pays must be exactly the amount the database quoted.
    if (text.includes('pass_fees_to_customer')) {
      walkNodes(parseSource(relative, text), (node) => {
        const named = (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'pass_fees_to_customer';
        if (!named) return;
        const parent = node.parent;
        const literalFalse = ts.isPropertyAssignment(parent) && parent.name === node && parent.initializer.kind === ts.SyntaxKind.FalseKeyword;
        if (!literalFalse) out.push(`${relative}: pass_fees_to_customer may appear only as the literal false`);
      });
    }
  }
  // Phased with slice S3: until the previous processor's tables and columns are dropped, the code that
  // reads them legitimately names them. The migration that drops them switches the rule on.
  if (readIfExists(root, PROCESSOR_CONTRACT_MIGRATION) !== null) {
    for (const relative of production.filter((file) => /^(?:src|worker)\//.test(file))) {
      if (PROCESSOR_IDENTIFIER_EXEMPT.some((prefix) => relative === prefix || (prefix.endsWith('/') && relative.startsWith(prefix)))) continue;
      const text = readIfExists(root, relative);
      if (text !== null && PROCESSOR_IDENTIFIER.test(text)) {
        out.push(`${relative}: names the previous payment processor (STRIPE_, api.stripe.com, Stripe-Signature, stripe_ columns, stripe.com) — it was dropped by ${PROCESSOR_CONTRACT_MIGRATION}`);
      }
    }
  }
  return out;
}

/** Item 8: a migration is committed to git and carries no key, whatever a comment says. */
function paymentsMigrationFailures(root) {
  const out = [];
  const directory = path.join(root, 'supabase/migrations');
  if (!fs.existsSync(directory)) return out;
  for (const name of fs.readdirSync(directory).filter((file) => file.endsWith('.sql'))) {
    const text = fs.readFileSync(path.join(directory, name), 'utf8');
    if (/hp_(?:live|test)_/i.test(text)) out.push(`supabase/migrations/${name}: a migration must not carry a payment API key`);
    // Public crypto receive addresses (Sui is 0x + 64 hex) are deposit targets shown to members, not secrets.
    const withoutPublicWallets = text.replace(/0x[0-9a-fA-F]{64}/g, '');
    if (/[0-9a-f]{48,}/i.test(withoutPublicWallets)) out.push(`supabase/migrations/${name}: a migration must not contain a secret (a run of 48 or more hex digits)`);
  }
  return out;
}

/** Every card-payments rule, against the tree at `root`. Pure: returns messages, never exits. */
export function cardPaymentsFailures(root, files) {
  return [
    ...paymentsModuleFailures(root),
    ...paymentsSecretFailures(root, files),
    ...paymentsContainmentFailures(root, files),
    ...paymentsMigrationFailures(root),
    // The two staff-only modules of the panel are console-only (scripts/console-isolation.mjs).
    ...missingText(root, 'scripts/console-isolation.mjs', ["'src/components/AdminCardPayments.tsx'", "'src/lib/paymentsAdminClient.ts'"]),
  ];
}

for (const failure of cardPaymentsFailures(ROOT, sourceFiles)) fail(failure);

// Web deploy smoke (2026-11-10): a vite build without VITE_SUPABASE_* shipped a black empty
// #root. pages:deploy / cf:deploy / build:web must run scripts/web-build-smoke.mjs before and
// after the build — do not remove these wires to make a worktree without .env "pass".
requireText('scripts/web-build-smoke.mjs', ['REQUIRED_VITE_KEYS', 'VITE_SUPABASE_URL', 'judgeBuiltBundle', 'black screen']);
requireText('scripts/pages-deploy.mjs', ["scripts/web-build-smoke.mjs', '--pre'", "scripts/web-build-smoke.mjs', 'dist'"]);
{
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const script of ['cf:deploy', 'build:web']) {
    const body = pkg.scripts?.[script] ?? '';
    if (!body.includes('web-build-smoke.mjs --pre') || !body.includes('web-build-smoke.mjs dist')) {
      fail(`package.json scripts.${script} must run web-build-smoke.mjs before and after vite build`);
    }
  }
}

// --- The staff console (src/console, worker/console): no admin or employee code in a public
// bundle, Cloudflare Access verified before any byte, and the console's hostname in no file.
// The rules live in scripts/console-isolation.mjs, which the deploy scripts also run on the
// built output.
for (const failure of staffConsoleFailures(ROOT)) fail(failure);

// Reporting happens only when this file is the script being run: an import (the rule tests)
// must neither print nor exit.
if (IS_ENTRY_POINT) {
  if (failures.length) {
    console.error('Security gate failed:');
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log(`Security gate passed: ${sourceFiles.length} source files and all mandatory invariants checked.`);
}
