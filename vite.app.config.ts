/**
 * The native app's bundle (docs/mobile-app.md): `npm run build:app` → dist-app/, which Capacitor
 * copies into the iOS and Android projects (`npx cap sync`).
 *
 * Same code, same plugins and same chunking as the site's build (vite.config.ts), with the
 * differences a phone needs:
 *   - one document, index.html, rewritten for the phone by vite/appHtml.ts (the policy as a
 *     meta, no manifest, no boot scripts); ads.html and business.html are web hosts only;
 *   - __NATIVE_APP__ is true, so src/lib/platform.ts addresses the site and the native
 *     modules (src/native/) are part of the bundle — the site's build folds them away;
 *   - no public/ folder: the canvas library, covers, maps and icons (about 100 MB) stay on the
 *     site, which the app fetches them from (src/lib/platform.ts); the bundle carries only its
 *     own code, styles and the pictures it imports.
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { appHtml } from './vite/appHtml';

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(String(Date.now())),
    __NATIVE_APP__: 'true',
  },
  plugins: [react(), tailwindcss(), appHtml()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  publicDir: false,
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'dist-app',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
      output: {
        // As in vite.config.ts: the shell's libraries in named chunks, everything else by route.
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'motion': ['motion'],
          'supabase': ['@supabase/supabase-js'],
        },
      },
    },
  },
});
