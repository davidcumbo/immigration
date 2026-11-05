/**
 * Build of the staff console (console.html → dist-console), kept apart from the public build on
 * purpose: immitrip.com's dist/ must never hold a byte of the admin dashboard or the employee
 * panel, and dist-console holds nothing of the public site (the security gate checks both).
 *
 *   npm run console:build   →   vite build --config vite.console.config.ts --mode console
 *
 * Mode "console" is what src/lib/supabase.ts reads to keep the session in the tab. publicDir is
 * off: the public folder (robots.txt, covers, the Service Worker, _headers) belongs to the site.
 * The console's Worker serves this output with its own headers (worker/console/headers.ts).
 */
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  // Read by queryClient.ts at load time, as in vite.config.ts.
  define: {
    __BUILD_ID__: JSON.stringify(String(Date.now())),
    // The console is a web page, never the native app (src/lib/platform.ts).
    __NATIVE_APP__: 'false',
  },
  plugins: [react(), tailwindcss()],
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
    outDir: 'dist-console',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        console: path.resolve(__dirname, 'console.html'),
      },
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
});
