import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;

export default defineConfig({
  // Mirrors vite.config.ts's own `define`: queryClient.ts reads __BUILD_ID__
  // at module load time (it composes the persisted-cache buster from it), so
  // any test that imports that module needs the same global defined here too
  // — otherwise it's a bare, undeclared identifier and throws a
  // ReferenceError before a single test in the file can run. Version tracks
  // package.json like the Vite production define.
  define: {
    __BUILD_ID__: JSON.stringify('test'),
    __APP_VERSION__: JSON.stringify(packageVersion),
    // Tests run the web build's shape; the native branches are exercised through the pure
    // functions in src/lib/platform.ts, which take `native` as an argument.
    __NATIVE_APP__: 'false',
  },
  test: {
    // Node stays the default: almost every test here is pure logic, and node
    // starts an order of magnitude faster than jsdom.
    environment: 'node',
    // Files that need a DOM opt in with a `// @vitest-environment jsdom`
    // docblock (see sessionIsolation.test.ts). They also need this URL: jsdom
    // gives the default about:blank document an opaque origin, and disables
    // localStorage entirely on an opaque origin — so without it those tests
    // fail on `localStorage` being undefined instead of on the behaviour they
    // are asserting.
    environmentOptions: {
      jsdom: { url: 'https://immitrip.com' },
    },
    // Installs an in-memory localStorage for the jsdom tests. jsdom 30 defers
    // Web Storage to Node's built-in, which is inert without --localstorage-file,
    // so without this a jsdom `window` has no localStorage and any module that
    // reads it at import time fails to load. No-op under the node environment.
    setupFiles: ['src/test/setupStorage.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'worker/**/*.test.ts', 'worker-ai/**/*.test.ts', 'worker-backup/**/*.test.ts', 'worker-social/**/*.test.ts', 'functions/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // A handful of files (worker/localJwtVerification.test.ts,
    // src/lib/routePrefetch.test.ts, publicAccess.test.ts, serviceWorker.test.ts)
    // call vi.resetModules() in beforeEach to get a genuinely fresh module-scope
    // cache per test — load-bearing for what they actually test (JWKS/auth-result
    // caching behaviour), not something that can just move to beforeAll. That
    // means a cold, uncached re-transform of worker/index.ts (a large file with a
    // large dependency graph) on every single test. As the codebase has grown
    // this has started occasionally exceeding vitest's 5000ms/10000ms defaults
    // under ordinary machine load — confirmed reproducible 3/3 runs on
    // 2026-09-11, always in this exact hook, never a real hang (the import always
    // completes, just sometimes past the default window). Raised rather than
    // removing the reset: the slow part is legitimate work, not a bug.
    testTimeout: 15000,
    hookTimeout: 20000,
  },
});
