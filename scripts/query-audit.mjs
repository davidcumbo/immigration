import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const MINIMUM_REFETCH_INTERVAL_MS = 30_000;
const QUERY_HOOKS = new Set(['useQuery', 'useInfiniteQuery']);
const SENSITIVE_PERSISTED_ROOTS = new Set([
  'profile',
  'messages',
  'bookings',
  'saved-items',
  'admin',
  'locations',
  'ai-chat',
]);
const failures = [];
const sourceFiles = [];
const queryDefinitions = [];
let queryHookCount = 0;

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
  return `${relative}:${point.line + 1}:${point.character + 1}`;
}

function propertyName(property) {
  if (!property?.name) return null;
  if (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) {
    return property.name.text;
  }
  return null;
}

function objectProperty(object, name) {
  return object.properties.find((property) => propertyName(property) === name);
}

function propertyInitializer(property) {
  return property && ts.isPropertyAssignment(property) ? property.initializer : null;
}

function containsOptionalChain(node) {
  let found = false;
  function visit(child) {
    if (child.questionDotToken) found = true;
    if (!found) ts.forEachChild(child, visit);
  }
  visit(node);
  return found;
}

function staticNumber(expression) {
  if (!expression) return null;
  if (ts.isNumericLiteral(expression)) return Number(expression.text);
  if (ts.isParenthesizedExpression(expression)) return staticNumber(expression.expression);
  if (ts.isPrefixUnaryExpression(expression)) {
    const value = staticNumber(expression.operand);
    if (value === null) return null;
    if (expression.operator === ts.SyntaxKind.MinusToken) return -value;
    if (expression.operator === ts.SyntaxKind.PlusToken) return value;
    return null;
  }
  if (ts.isBinaryExpression(expression)) {
    const left = staticNumber(expression.left);
    const right = staticNumber(expression.right);
    if (left === null || right === null) return null;
    switch (expression.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken: return left + right;
      case ts.SyntaxKind.MinusToken: return left - right;
      case ts.SyntaxKind.AsteriskToken: return left * right;
      case ts.SyntaxKind.SlashToken: return right === 0 ? null : left / right;
      default: return null;
    }
  }
  return null;
}

function normalizedText(node, sourceFile) {
  return node.getText(sourceFile).replace(/\s+/g, ' ').trim();
}

function localConstants(sourceFile) {
  const constants = new Map();
  function inspect(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      constants.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, inspect);
  }
  inspect(sourceFile);
  return constants;
}

function resolveExpression(expression, constants, seen = new Set()) {
  if (!expression || !ts.isIdentifier(expression)) return expression;
  if (seen.has(expression.text)) return expression;
  const resolved = constants.get(expression.text);
  if (!resolved) return expression;
  seen.add(expression.text);
  return resolveExpression(resolved, constants, seen);
}

function keyPartShape(expression, constants) {
  const resolved = resolveExpression(expression, constants);
  if (ts.isStringLiteralLike(resolved)) return JSON.stringify(resolved.text);
  if (ts.isNumericLiteral(resolved)) return resolved.text;
  if (resolved.kind === ts.SyntaxKind.TrueKeyword) return 'true';
  if (resolved.kind === ts.SyntaxKind.FalseKeyword) return 'false';
  return '<dynamic>';
}

function queryKeyDetails(expression, constants) {
  const resolved = resolveExpression(expression, constants);
  if (!resolved || !ts.isArrayLiteralExpression(resolved) || resolved.elements.length === 0) {
    return null;
  }
  const first = resolveExpression(resolved.elements[0], constants);
  if (!ts.isStringLiteralLike(first)) return null;
  return {
    root: first.text,
    signature: `[${resolved.elements.map((element) => keyPartShape(element, constants)).join(',')}]`,
  };
}

function inspectQueryCall(node, sourceFile, relative, constants) {
  const expression = node.expression;
  const hookName = ts.isIdentifier(expression)
    ? expression.text
    : ts.isPropertyAccessExpression(expression)
      ? expression.name.text
      : null;
  if (!hookName || !QUERY_HOOKS.has(hookName)) return;

  queryHookCount++;
  const options = resolveExpression(node.arguments[0], constants);
  if (!options || !ts.isObjectLiteralExpression(options)) return;

  const keyExpression = propertyInitializer(objectProperty(options, 'queryKey'));
  if (!keyExpression) return;

  if (containsOptionalChain(keyExpression) && !objectProperty(options, 'enabled')) {
    failures.push(
      `${sourceLocation(node, sourceFile, relative)}: optional queryKey values require an enabled guard`,
    );
  }

  const details = queryKeyDetails(keyExpression, constants);
  const queryFn = propertyInitializer(objectProperty(options, 'queryFn'));
  if (details && queryFn) {
    queryDefinitions.push({
      ...details,
      queryFn: normalizedText(queryFn, sourceFile),
      location: sourceLocation(node, sourceFile, relative),
    });
  }
}

function inspectStaticPolicy(node, sourceFile, relative) {
  if (!ts.isPropertyAssignment(node)) return;
  const name = propertyName(node);

  if (name === 'refetchOnWindowFocus' && node.initializer.kind === ts.SyntaxKind.TrueKeyword) {
    failures.push(
      `${sourceLocation(node, sourceFile, relative)}: refetchOnWindowFocus:true is forbidden; use staleTime and explicit invalidation`,
    );
  }

  if (name === 'refetchInterval') {
    const interval = staticNumber(node.initializer);
    if (interval !== null && interval > 0 && interval < MINIMUM_REFETCH_INTERVAL_MS) {
      failures.push(
        `${sourceLocation(node, sourceFile, relative)}: refetchInterval ${interval}ms is below the ${MINIMUM_REFETCH_INTERVAL_MS}ms floor`,
      );
    }
  }
}

walk('src');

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
  const constants = localConstants(sourceFile);

  function inspect(node) {
    if (ts.isCallExpression(node)) {
      const called = ts.isIdentifier(node.expression)
        ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : null;
      if (called === 'useIsFetching') {
        const filter = node.arguments[0];
        if (!filter || (ts.isObjectLiteralExpression(filter) && filter.properties.length === 0)) {
          failures.push(
            `${sourceLocation(node, sourceFile, relative)}: global useIsFetching requires a scoped query filter`,
          );
        }
      }
      inspectQueryCall(node, sourceFile, relative, constants);
    }

    inspectStaticPolicy(node, sourceFile, relative);
    ts.forEachChild(node, inspect);
  }

  inspect(sourceFile);
}

const definitionsBySignature = new Map();
for (const definition of queryDefinitions) {
  const key = `${definition.root}:${definition.signature}`;
  const existing = definitionsBySignature.get(key);
  if (!existing) {
    definitionsBySignature.set(key, definition);
  } else if (existing.queryFn !== definition.queryFn) {
    failures.push(
      `${definition.location}: query key ${definition.signature} collides with a different queryFn at ${existing.location}`,
    );
  }
}

const providerPath = path.join(ROOT, 'src/components/QueryProvider.tsx');
const providerText = fs.readFileSync(providerPath, 'utf8');
if (!providerText.includes("from '../lib/queryPolicy'")) {
  failures.push('src/components/QueryProvider.tsx: persistence must import the central query policy');
}
if (!providerText.includes('isPersistablePublicQueryKey(query.queryKey)')) {
  failures.push('src/components/QueryProvider.tsx: persistence must call isPersistablePublicQueryKey');
}
if (/const\s+PERSISTED_PUBLIC_QUERY_ROOTS\s*=/.test(providerText)) {
  failures.push('src/components/QueryProvider.tsx: local persistence allowlists are forbidden');
}

const policyPath = path.join(ROOT, 'src/lib/queryPolicy.ts');
const policyText = fs.readFileSync(policyPath, 'utf8');
const policySource = ts.createSourceFile(
  'src/lib/queryPolicy.ts',
  policyText,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);
let persistedRoots = null;
function inspectPolicy(node) {
  if (
    ts.isVariableDeclaration(node)
    && ts.isIdentifier(node.name)
    && node.name.text === 'PERSISTED_PUBLIC_QUERY_ROOTS'
    && node.initializer
    && ts.isCallExpression(node.initializer)
    && node.initializer.expression.getText(policySource) === 'Object.freeze'
  ) {
    let array = node.initializer.arguments[0];
    while (
      array
      && (
        ts.isAsExpression(array)
        || ts.isSatisfiesExpression(array)
        || ts.isParenthesizedExpression(array)
      )
    ) {
      array = array.expression;
    }
    if (array && ts.isArrayLiteralExpression(array)) {
      persistedRoots = array.elements
        .filter(ts.isStringLiteralLike)
        .map((element) => element.text);
    }
  }
  ts.forEachChild(node, inspectPolicy);
}
inspectPolicy(policySource);

if (!persistedRoots) {
  failures.push('src/lib/queryPolicy.ts: PERSISTED_PUBLIC_QUERY_ROOTS must be an Object.freeze string array');
} else {
  for (const root of persistedRoots) {
    if (SENSITIVE_PERSISTED_ROOTS.has(root)) {
      failures.push(`src/lib/queryPolicy.ts: sensitive query root cannot be persisted: ${root}`);
    }
  }
}

if (failures.length) {
  console.error('Query audit failed:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `Query audit passed: ${queryHookCount} query hooks checked; central public-only persistence and refetch safeguards enforced.`,
);