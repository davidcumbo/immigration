import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {visualizer} from 'rollup-plugin-visualizer';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    // Stamped once per `vite build` invocation, not per request — used as the
    // React Query persisted-cache buster (see QueryProvider.tsx) so every
    // deploy discards visitors' stale localStorage cache instead of waiting
    // out its own staleTime/gcTime.
    define: {
      __BUILD_ID__: JSON.stringify(String(Date.now())),
    },
    plugins: [
      react(),
      tailwindcss(),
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
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          // Keep only libraries that are part of the shell in explicit chunks.
          // Editor, charts and PDF libraries belong to lazy routes/actions; forcing
          // them into named manual chunks made Vite preload them on every visit.
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'motion': ['framer-motion', 'motion'],
            // LanguageContext.tsx is ~490KB of source (a flat { en, pt, fr, es } dictionary for
            // every UI string) and was previously the single largest contributor to the main
            // entry chunk — bigger than Feed, PostCard, Stories and Navigation combined. It is
            // imported statically from main.tsx (detectBrowserLanguage() runs before first
            // render), so this does not defer it or change when it loads — the browser still
            // fetches it before first paint, in parallel with the entry chunk via
            // modulepreload. What it buys: the entry chunk shrinks by that ~490KB, and a
            // deploy that only touches app logic (not translated copy) no longer forces
            // returning visitors to re-download the whole dictionary under a new content hash.
            'i18n': [path.resolve(__dirname, './src/lib/LanguageContext.tsx')],
          },
        },
      },
    },
  };
});
