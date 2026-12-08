/**
 * DEV preview for CaseJourneyDashboard — real component + fixture shared_dashboard.
 * Usage: node scripts/case-painel-preview.mjs
 * Then open http://127.0.0.1:5199/
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.CASE_PANEL_PREVIEW_PORT || 5199);

const vite = await createViteServer({
  root,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  clearScreen: false,
});

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Case Painel preview</title>
  </head>
  <body style="margin:0;background:#000;color:#fff">
    <div id="root"></div>
    <script type="module" src="/src/business/relocation/casePainelPreview.tsx"></script>
  </body>
</html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = req.url || '/';
    if (url === '/' || url.startsWith('/?')) {
      const transformed = await vite.transformIndexHtml(url, html);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html');
      res.end(transformed);
      return;
    }
    vite.middlewares(req, res, () => {
      res.statusCode = 404;
      res.end('Not found');
    });
  } catch (err) {
    vite.ssrFixStacktrace(err);
    res.statusCode = 500;
    res.end(String(err?.stack || err));
  }
});

server.listen(port, '127.0.0.1', () => {
  // eslint-disable-next-line no-console
  console.log(`case-painel-preview http://127.0.0.1:${port}/`);
});
