import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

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
    plugins: [react(), tailwindcss()],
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
          // Split heavy third-party libraries into separate, cacheable chunks so the
          // main app bundle is smaller and vendor code caches across deploys.
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'editor': [
              '@tiptap/react',
              '@tiptap/starter-kit',
              '@tiptap/extension-placeholder',
              '@tiptap/extension-table',
              '@tiptap/extension-table-row',
              '@tiptap/extension-table-cell',
              '@tiptap/extension-table-header',
              '@tiptap/extension-bubble-menu',
              '@tiptap/extension-subscript',
              '@tiptap/extension-superscript',
            ],
            'charts': ['recharts'],
            'pdf': ['jspdf', 'html2canvas', 'qrcode'],
            'motion': ['framer-motion', 'motion'],
          },
        },
      },
    },
  };
});
