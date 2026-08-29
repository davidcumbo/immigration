import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Mirrors vite.config.ts's own `define`: queryClient.ts reads __BUILD_ID__
  // at module load time (it composes the persisted-cache buster from it), so
  // any test that imports that module needs the same global defined here too
  // — otherwise it's a bare, undeclared identifier and throws a
  // ReferenceError before a single test in the file can run. The actual
  // value doesn't matter for tests, only that it's a stable string.
  define: {
    __BUILD_ID__: JSON.stringify('test'),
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
    include: ['src/**/*.test.ts', 'worker/**/*.test.ts'],
  },
});
