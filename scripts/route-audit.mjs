import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const failures = [];
const sourceFiles = [];

// Every path explicitly routed through Cloudflare Pages Functions must have a matching
// function. Otherwise Pages intercepts the URL but never forwards it to the backend
// Worker (the failure mode that left Shorts present in R2 but impossible to play).
const pagesRoutesPath = path.join(ROOT, 'public/_routes.json');
if (fs.existsSync(pagesRoutesPath)) {
  const pagesRoutes = JSON.parse(fs.readFileSync(pagesRoutesPath, 'utf8'));
  for (const route of pagesRoutes.include ?? []) {
    if (typeof route !== 'string' || !route.startsWith('/')) continue;
    const relativeHandler = route.endsWith('/*')
      ? path.join('functions', route.slice(1, -2), '[[path]].ts')
      : path.join('functions', route.slice(1) + '.ts');
    if (!fs.existsSync(path.join(ROOT, relativeHandler))) {
      failures.push(`public/_routes.json: ${route} has no Pages Function handler at ${relativeHandler}`);
    }
  }

  // ...and the REVERSE, which is the direction that actually bites. A handler with no
  // matching include is invisible: Pages never invokes it, the path falls through to the
  // SPA fallback, and the URL answers 200 with index.html instead of the media it should
  // serve. Nothing fails, nothing logs — the video just never plays. (Caught exactly this
  // on /story-media/* in production, after the same class of bug had already cost Shorts.)
  const includes = new Set(pagesRoutes.include ?? []);
  const functionsDir = path.join(ROOT, 'functions');
  if (fs.existsSync(functionsDir)) {
    for (const entry of fs.readdirSync(functionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!fs.existsSync(path.join(functionsDir, entry.name, '[[path]].ts'))) continue;
      if (!includes.has(`/${entry.name}/*`)) {
        failures.push(
          `functions/${entry.name}/[[path]].ts is never invoked: `
          + `public/_routes.json is missing "/${entry.name}/*"`,
        );
      }
    }
  }
}

function walk(relativeDirectory) {
  const absoluteDirectory = path.join(ROOT, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) return;
  for (const entry of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const relative = path.posix.join(relativeDirectory.replaceAll('\\', '/'), entry.name);
    if (entry.isDirectory()) {
      walk(relative);
    } else if (/\.(?:ts|tsx)$/.test(entry.name) && !/\.(?:test|spec)\.[^.]+$/.test(entry.name)) {
      sourceFiles.push(relative);
    }
  }
}

function sourceLocation(node, sourceFile, relative) {
  const point = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return relative + ':' + (point.line + 1) + ':' + (point.character + 1);
}

function jsxAttribute(attributes, name) {
  return attributes.properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.text === name,
  );
}

function expressionTargets(expression) {
  if (!expression) return [];
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  if (ts.isTemplateExpression(expression)) {
    if (
      !expression.head.text.includes('?')
      && expression.templateSpans.some((span) => (
        !ts.isIdentifier(span.expression)
        && !ts.isPropertyAccessExpression(span.expression)
        && !ts.isElementAccessExpression(span.expression)
      ))
    ) return [];

    let value = expression.head.text;
    for (const span of expression.templateSpans) {
      value += ':dynamic' + span.literal.text;
    }
    return [value];
  }
  if (ts.isConditionalExpression(expression)) {
    return [
      ...expressionTargets(expression.whenTrue),
      ...expressionTargets(expression.whenFalse),
    ];
  }
  return [];
}

function routeSegments(value) {
  const pathname = value.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  return pathname === '/' ? [] : pathname.split('/').filter(Boolean);
}

function matchesDefinedRoute(target, definedRoute) {
  const targetSegments = routeSegments(target);
  const routeParts = routeSegments(definedRoute);
  if (targetSegments.length !== routeParts.length) return false;

  return routeParts.every((part, index) => (
    part.startsWith(':')
    || (targetSegments[index] !== ':dynamic' && part === targetSegments[index])
  ));
}

walk('src');

// Two browser applications share this bundle: HIMMIH (src/App.tsx) and HIMMIH Ads
// (src/ads/AdsApp.tsx, served only on ads.immitrip.com). Each has its own router, so each is
// audited against its own route table: a link inside src/ads/ must resolve to an Ads route,
// and any other link to a HIMMIH route.
const ADS_APP_DIR = 'src/ads/';
function loadRoutes(relative) {
  const text = fs.readFileSync(path.join(ROOT, relative), 'utf8');
  const paths = Array.from(text.matchAll(/<Route\s+path="([^"]+)"/g), (match) => match[1]).filter((route) => route !== '*');
  const counts = new Map();
  for (const route of paths) counts.set(route, (counts.get(route) || 0) + 1);
  for (const [route, count] of counts) {
    if (count > 1) failures.push(relative + ': duplicate route definition: ' + route);
  }
  return paths;
}
const concreteRoutes = loadRoutes('src/App.tsx');
const adsRoutes = loadRoutes('src/ads/AdsApp.tsx');

const navigationTargets = [];
const routeContainers = [];

for (const relative of sourceFiles) {
  const absolute = path.join(ROOT, relative);
  const text = fs.readFileSync(absolute, 'utf8');
  const sourceFile = ts.createSourceFile(
    relative,
    text,
    ts.ScriptTarget.Latest,
    true,
    relative.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  function recordTargets(node, expressions) {
    for (const expression of expressions) {
      for (const target of expressionTargets(expression)) {
        if (target.startsWith('/') && !target.startsWith('//')) {
          navigationTargets.push({
            target,
            location: sourceLocation(node, sourceFile, relative),
            ads: relative.startsWith(ADS_APP_DIR),
          });
        }
      }
    }
  }

  function inspect(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'navigate') {
      recordTargets(node, node.arguments.slice(0, 1));
    }

    if (
      ts.isCallExpression(node)
      && ['window.location.assign', 'window.location.replace'].includes(node.expression.getText(sourceFile))
    ) {
      const internalTargets = expressionTargets(node.arguments[0]).filter(
        (target) => target.startsWith('/') && !target.startsWith('//'),
      );
      if (internalTargets.length) {
        failures.push(sourceLocation(node, sourceFile, relative) + ': internal navigation must use React Router');
      }
    }

    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isPropertyAccessExpression(node.left)
      && node.left.name.text === 'href'
      && /(?:^|\.)location$/.test(node.left.expression.getText(sourceFile))
    ) {
      const internalTargets = expressionTargets(node.right).filter(
        (target) => target.startsWith('/') && !target.startsWith('//'),
      );
      if (internalTargets.length) {
        failures.push(sourceLocation(node, sourceFile, relative) + ': internal navigation must not reload the application');
      }
    }

    if (ts.isJsxOpeningLikeElement(node)) {
      const tag = node.tagName.getText(sourceFile);
      if (tag === 'Routes') {
        routeContainers.push(sourceLocation(node, sourceFile, relative));
        if (jsxAttribute(node.attributes, 'location')) {
          failures.push(sourceLocation(node, sourceFile, relative) + ': alternate/hidden route trees are forbidden');
        }
      }

      if (['Link', 'NavLink', 'Navigate'].includes(tag)) {
        const to = jsxAttribute(node.attributes, 'to');
        if (to?.initializer) {
          if (ts.isStringLiteral(to.initializer)) {
            recordTargets(to, [to.initializer]);
          } else if (ts.isJsxExpression(to.initializer)) {
            recordTargets(to, [to.initializer.expression]);
          }
        }
      }

      if (tag === 'a') {
        const href = jsxAttribute(node.attributes, 'href');
        if (href?.initializer && ts.isStringLiteral(href.initializer)) {
          const value = href.initializer.text;
          if (value.startsWith('/') && !value.startsWith('//')) {
            failures.push(sourceLocation(href, sourceFile, relative) + ': internal links must use Link/NavLink');
          }
        }
      }
    }

    ts.forEachChild(node, inspect);
  }

  inspect(sourceFile);
}

const socialContainers = routeContainers.filter((location) => !location.startsWith(ADS_APP_DIR));
const adsContainers = routeContainers.filter((location) => location.startsWith(ADS_APP_DIR));
if (socialContainers.length !== 1) {
  failures.push('Expected exactly one mounted <Routes> tree, found ' + socialContainers.length);
} else if (!socialContainers[0].startsWith('src/components/RedditNavigation.tsx:')) {
  failures.push('The single <Routes> tree must be owned by RedditNavigationManager');
}
if (adsContainers.length !== 1 || !adsContainers[0].startsWith('src/ads/AdsApp.tsx:')) {
  failures.push('HIMMIH Ads must have exactly one <Routes> tree, in src/ads/AdsApp.tsx (found ' + adsContainers.length + ')');
}

for (const navigation of navigationTargets) {
  const routes = navigation.ads ? adsRoutes : concreteRoutes;
  if (!routes.some((route) => matchesDefinedRoute(navigation.target, route))) {
    failures.push(navigation.location + ': no route matches internal destination ' + navigation.target);
  }
}

const navigationManager = fs.readFileSync(
  path.join(ROOT, 'src/components/RedditNavigation.tsx'),
  'utf8',
);
for (const forbidden of ['pendingLocation', 'displayLocation', 'useIsFetching', 'preloading-container']) {
  if (navigationManager.includes(forbidden)) {
    failures.push('src/components/RedditNavigation.tsx: forbidden intermediate navigation state: ' + forbidden);
  }
}

if (failures.length) {
  console.error('Route audit failed:');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

console.log(
  'Route audit passed: '
  + concreteRoutes.length
  + ' unique routes (+ '
  + adsRoutes.length
  + ' Ads), '
  + navigationTargets.length
  + ' static internal destinations, one mounted route tree.',
);
