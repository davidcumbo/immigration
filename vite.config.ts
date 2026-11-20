import { readFileSync } from 'node:fs';
import path from 'path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig, loadEnv} from 'vite';
import {visualizer} from 'rollup-plugin-visualizer';
import { surfacePreload } from './vite/surfacePreload';
import { missingFileNotFound } from './vite/missingFileNotFound';

const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;

/**
 * Folds a fixed salt into every chunk's content hash, so bumping it renames every chunk.
 *
 * Why this exists: a request for a chunk name the live deployment does not have is answered
 * with index.html — status 200, and with the `immutable, one year` header the /assets/* rule
 * in public/_headers puts on that path — and Cloudflare's CDN keeps that wrong answer under
 * the chunk's URL. On 2026-10-05 three chunk names were poisoned that way on immitrip.com,
 * seconds after a deploy, while the edge was still switching deployments. Chunk names come
 * from content, so an unchanged module would get the same poisoned name in every later
 * build; the salt is what moves the build off those names without a cache purge.
 */
const CHUNK_NAME_SALT = '2026-10-05a';
function chunkNameSalt(salt: string) {
  return { name: 'chunk-name-salt', augmentChunkHash: () => salt };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    // Stamped once per `vite build` invocation, not per request — composed
    // into the React Query persisted-cache buster (queryClient.ts's
    // PERSISTENCE_BUSTER, consumed by QueryProvider.tsx) so every deploy
    // discards visitors' stale IndexedDB-persisted cache instead of waiting
    // out its own staleTime/gcTime. Mirrored in vitest.config.ts's own
    // `define` so tests that import queryClient.ts see the same global
    // rather than hitting a ReferenceError.
    define: {
      __BUILD_ID__: JSON.stringify(String(Date.now())),
      // Tracks package.json / PLATFORM_VERSION.md (platform 1.0.0+).
      __APP_VERSION__: JSON.stringify(packageVersion),
      // The web build: never the native app (src/lib/platform.ts). A constant, so every native
      // branch — and the src/native modules behind them — folds away from these bundles.
      __NATIVE_APP__: 'false',
    },
    plugins: [
      react(),
      tailwindcss(),
      // One index.html serves HIMMIH and HIMMIH Ads; preload only the current host's surface.
      surfacePreload(),
      chunkNameSalt(CHUNK_NAME_SALT),
      // A miss under a year-cached folder is a 404 with no-store, never the app (see the file).
      missingFileNotFound(),
      // Opt-in bundle treemap for ad-hoc audits (`ANALYZE=true npm run build:web`). Writes a
      // local, gitignored HTML report — never runs in a normal or CI build, and the report is
      // module names/sizes only, nothing from the app's runtime data.
      process.env.ANALYZE === 'true' && visualizer({
        filename: 'dist/bundle-stats.html',
        gzipSize: true,
        brotliSize: true,
        template: 'treemap',
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    // MapLibre starts its tile-decoding worker with `{ type: 'module' }`, so the
    // worker bundle Vite emits for it (see MapEngine.tsx) has to be an ES
    // module. Vite's default here is 'iife', which that constructor cannot load.
    worker: {
      format: 'es',
    },
    build: {
      // Skip per-chunk gzip reporting — on low-RAM Windows boxes the reporter's
      // zlib pass throws "insufficient memory" after a full transform (1.0.186).
      reportCompressedSize: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        // Three documents, one bundle graph: index.html (HIMMIH, with a host router that also
        // covers the Ads and Business hosts), ads.html (HIMMIH Ads only) and business.html
        // (HIMMIH Business only). See docs/himmih-ads.md §2 and docs/himmih-business.md.
        input: {
          main: path.resolve(__dirname, 'index.html'),
          ads: path.resolve(__dirname, 'ads.html'),
          business: path.resolve(__dirname, 'business.html'),
        },
        output: {
          // Keep only libraries that are part of the shell in explicit chunks.
          // Editor, charts and PDF libraries belong to lazy routes/actions; forcing
          // them into named manual chunks made Vite preload them on every visit.
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            // 'framer-motion' was a second copy of this same library (the
            // package was renamed/superseded by 'motion') — every import site
            // was migrated onto 'motion/react' (Phase 8) and the dependency
            // removed, so this only needs to name one package now.
            'motion': ['motion'],
            // supabase-js is ~200KB raw / ~53KB gzip and is on the critical path
            // either way (the shell's auth bootstrap needs it). It is named here
            // for cache stability, not to defer it: it used to ride along in the
            // old 'i18n' chunk — LanguageContext imports the client — so when
            // that chunk was removed it silently fell into the entry chunk,
            // where every app-code deploy would re-hash it and force returning
            // visitors to re-download a library that had not changed.
            'supabase': ['@supabase/supabase-js'],
            // There is deliberately no 'i18n' manual chunk any more. The four
            // language dictionaries used to live inline in LanguageContext.tsx and
            // were pinned here into one chunk, which kept them out of the entry
            // chunk but still put all 647KB (199KB gzip) of them on the critical
            // path — every visitor downloading four languages to read one.
            //
            // They are now src/lib/i18n/locales/<lang>.ts, reached only through the
            // static import() map in loadLocale.ts, so Rollup emits one chunk per
            // language and the browser fetches exactly the active one. Naming any
            // of them in manualChunks would merge them back into a single chunk and
            // silently undo that.
          },
        },
      },
    },
  };
});
