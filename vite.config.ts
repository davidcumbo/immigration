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
          // Keep only libraries that are part of the shell in explicit chunks.
          // Editor, charts and PDF libraries belong to lazy routes/actions; forcing
          // them into named manual chunks made Vite preload them on every visit.
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'motion': ['framer-motion', 'motion'],
          },
        },
      },
    },
  };
});
